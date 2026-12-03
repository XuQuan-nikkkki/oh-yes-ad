import { PrismaClient } from "@prisma/client";
import { employeeCompensationResponse } from "@/lib/employee-compensation-response";
import { sanitizeRequestBody } from "@/lib/sanitize-request-body";
import { PrismaPg } from "@prisma/adapter-pg";
import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import {
  requireFinanceOrAdminPermission,
  requireProjectWritePermission,
} from "@/lib/api-permissions";
import { DEFAULT_COLOR } from "@/lib/constants";
import { AUTH_SESSION_COOKIE, decodeAuthSession } from "@/lib/auth-session";
import { toNullableDecimal } from "@/lib/toNullableDecimal";
import { toSerializableNumber } from "@/lib/toSerializableNumber";
import {
  getProjectOutsourceTotal,
  normalizeProjectOutsourceItems,
} from "@/lib/project-outsource";
import { computeInitiationEstimatedAgencyFee } from "@/lib/prisma/project-initiation";
import { getNumericSystemSettings } from "@/lib/system-settings.server";
import { sumRentCostSnapshots } from "@/lib/project-cost-totals";
import { parseRequestedExecutionCostItems } from "@/lib/project-estimation-execution-cost";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});

const prisma = new PrismaClient({ adapter });

type RouteContext = {
  params: Promise<{ id: string }>;
};

const EXECUTION_COST_FIELD = "projectCostEstimation.executionCostType";

const toNullableNumber = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};


const toNullableString = (value: unknown) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

const upsertExecutionCostTypeOptions = async (values: string[]) => {
  const ids: string[] = [];
  for (const value of values) {
    const normalized = value.trim();
    if (!normalized) continue;
    const option = await prisma.selectOption.upsert({
      where: {
        field_value: {
          field: EXECUTION_COST_FIELD,
          value: normalized,
        },
      },
      create: {
        field: EXECUTION_COST_FIELD,
        value: normalized,
        color: DEFAULT_COLOR,
      },
      update: {},
      select: { id: true },
    });
    ids.push(option.id);
  }
  return ids;
};

const normalizeMembers = (value: unknown) => {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const rawEmployeeId =
        "employeeId" in item ? String((item as { employeeId?: unknown }).employeeId ?? "") : "";
      const employeeId = rawEmployeeId.trim();
      const allocationPercent = toNullableNumber(
        "allocationPercent" in item
          ? (item as { allocationPercent?: unknown }).allocationPercent
          : null,
      );
      if (!employeeId || allocationPercent === null) return null;
      return {
        employeeId,
        allocationPercent: Math.round(allocationPercent),
      };
    })
    .filter(
      (
        item,
      ): item is {
        employeeId: string;
        allocationPercent: number;
      } => Boolean(item),
    );
};

const includeDetail = {
  owner: {
    select: {
      id: true,
      name: true,
    },
  },
  executionCostTypes: {
    select: {
      id: true,
      value: true,
      color: true,
    },
  },
  executionCostItems: {
    select: {
      id: true,
      costTypeOptionId: true,
      requestedAmount: true,
      costTypeOption: { select: { id: true, value: true, color: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  outsourceItems: {
    select: {
      id: true,
      type: true,
      amount: true,
    },
    orderBy: { createdAt: "asc" as const },
  },
  members: {
    select: {
      id: true,
      initiationId: true,
      employeeId: true,
      allocationPercent: true,
      laborCostSnapshot: true,
      rentCostSnapshot: true,
      createdAt: true,
      updatedAt: true,
      employee: {
        select: {
          id: true,
          name: true,
          functionOption: { select: { value: true, color: true } },
          employmentStatusOption: { select: { value: true, color: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

const serializeInitiation = (
  initiation: {
    members: Array<{
      employee: {
        functionOption?: { value?: string | null } | null;
        employmentStatusOption?: { value?: string | null } | null;
      } | null;
    }> &
      Array<Record<string, unknown>>;
  } & Record<string, unknown>,
) => ({
  ...initiation,
  totalRentCost: sumRentCostSnapshots(initiation.members),
  type: "baseline",
  contractAmount: toSerializableNumber(initiation.contractAmount),
  estimatedAgencyFee: computeInitiationEstimatedAgencyFee(initiation),
  outsourceCost: getProjectOutsourceTotal(
    "outsourceItems" in initiation ? (initiation.outsourceItems as never) : [],
  ),
  members: Array.isArray(initiation.members)
    ? initiation.members.map((member) => ({
        ...member,
        estimationId: "initiationId" in member ? member.initiationId : undefined,
        employee: member.employee
          ? {
              ...member.employee,
              function: member.employee.functionOption?.value ?? null,
              employmentStatus: member.employee.employmentStatusOption?.value ?? null,
            }
          : null,
      }))
    : [],
});

const serializeProjectInitiationPayload = (
  projectId: string,
  initiation: ReturnType<typeof serializeInitiation> | null,
) => ({
  project: {
    id: projectId,
    latestInitiation: initiation,
    latestCostEstimation: initiation,
  },
});

export async function POST(req: NextRequest, context: RouteContext) {
  const body = await sanitizeRequestBody(req);
  const financialStructureId = String(body.financialStructureId ?? "").trim();
  const denied = financialStructureId
    ? await requireFinanceOrAdminPermission()
    : await requireProjectWritePermission();
  if (denied) return denied;

  const { id: projectId } = await context.params;
  if (!projectId) {
    return new Response("Missing project ID", { status: 400 });
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true },
  });
  if (!project) {
    return new Response("Project not found", { status: 404 });
  }

  const rawSession = (await cookies()).get(AUTH_SESSION_COOKIE)?.value;
  const session = rawSession ? decodeAuthSession(rawSession) : null;
  if (!session?.employeeId) {
    return new Response("Unauthorized", { status: 401 });
  }
  const estimatedDuration = toNullableNumber(body.estimatedDuration);
  if (estimatedDuration === null) {
    return new Response("Invalid estimatedDuration", { status: 400 });
  }
  const normalizedEstimatedDuration = Math.round(estimatedDuration);

  const members = normalizeMembers(body.members);
  const memberEmployeeIds = Array.from(new Set(members.map((item) => item.employeeId)));
  const [employeeRows, systemSettings] = await Promise.all([
    prisma.employee.findMany({
      where: { id: { in: memberEmployeeIds } },
      select: {
        id: true,
        salary: true,
        socialSecurity: true,
        providentFund: true,
      },
    }),
    getNumericSystemSettings(),
  ]);
  if (employeeRows.length !== memberEmployeeIds.length) {
    return new Response("Invalid employee IDs in members", { status: 400 });
  }
  const monthlyWorkdayBase = systemSettings.employeeMonthlyWorkdayBase;
  const monthlyRentCostPerEmployee =
    systemSettings.employeeDefaultWorkstationCost +
    systemSettings.employeeDefaultUtilityCost;
  const monthlyLaborCostByEmployeeId = new Map(
    employeeRows.map((item) => [
      item.id,
      Number(item.salary ?? 0) +
        Number(item.socialSecurity ?? 0) +
        Number(item.providentFund ?? 0),
    ]),
  );
  const memberCreateData = members.map((item) => ({
    employeeId: item.employeeId,
    allocationPercent: item.allocationPercent,
    laborCostSnapshot: Number(
      (
        ((monthlyLaborCostByEmployeeId.get(item.employeeId) ?? 0) /
          monthlyWorkdayBase) *
        normalizedEstimatedDuration *
        (item.allocationPercent / 100)
      ).toFixed(2),
    ),
    rentCostSnapshot: Number(
      (
        (monthlyRentCostPerEmployee / monthlyWorkdayBase) *
        normalizedEstimatedDuration *
        (item.allocationPercent / 100)
      ).toFixed(2),
    ),
  }));

  const totalLaborCost = memberCreateData.reduce(
    (sum, item) => sum + item.laborCostSnapshot,
    0,
  );

  const executionCostTypeValues = Array.from(new Set(Array.isArray(body.executionCostTypes)
    ? body.executionCostTypes
        .filter((item: unknown): item is string => typeof item === "string")
        .map((item: string) => item.trim())
        .filter(Boolean)
    : [])) as string[];
  const executionCostTypeOptionIds = await upsertExecutionCostTypeOptions(
    executionCostTypeValues,
  );
  const requestedCostItems = parseRequestedExecutionCostItems(
    body.executionCostItems,
    executionCostTypeValues,
  );
  if (!requestedCostItems) {
    return new Response("Invalid executionCostItems", { status: 400 });
  }
  const outsourceItems = normalizeProjectOutsourceItems(
    Array.isArray(body.outsourceItems) ? body.outsourceItems : [],
  );

  const [maxVersion, financialStructure, existingInitiationCount] =
    await Promise.all([
      prisma.projectInitiation.aggregate({
        where: { projectId },
        _max: { version: true },
      }),
      financialStructureId
        ? prisma.projectFinancialStructure.findUnique({
            where: { id: financialStructureId },
            select: { id: true, projectId: true, initiationId: true },
          })
        : Promise.resolve(null),
      financialStructureId
        ? prisma.projectInitiation.count({ where: { projectId } })
        : Promise.resolve(0),
    ]);
  if (financialStructureId) {
    if (!financialStructure) {
      return new Response("Project financial structure not found", {
        status: 404,
      });
    }
    if (financialStructure.projectId !== projectId) {
      return new Response(
        "financialStructureId does not belong to projectId",
        { status: 400 },
      );
    }
    if (financialStructure.initiationId) {
      return new Response("Project financial structure already linked", {
        status: 409,
      });
    }
    if (existingInitiationCount > 0) {
      return new Response("Project initiation already exists", { status: 409 });
    }
  }
  const nextVersion = (maxVersion._max.version ?? 0) + 1;

  const created = await prisma.$transaction(async (tx) => {
    const createdInitiation = await tx.projectInitiation.create({
      data: {
        project: {
          connect: {
            id: projectId,
          },
        },
        owner: {
          connect: {
            id: session.employeeId,
          },
        },
        version: nextVersion,
        estimatedDuration: normalizedEstimatedDuration,
        contractAmount: toNullableDecimal(body.contractAmount),
        totalLaborCost,
        agencyFeeRate:
          toNullableNumber(body.agencyFeeRate ?? body.agencyFee) ?? 0,
        outsourceRemark: toNullableString(body.outsourceRemark),
        otherExecutionCostRemark: toNullableString(body.otherExecutionCostRemark),
        outsourceItems: {
          create: outsourceItems.map((item) => ({
            type: item.type,
            amount: item.amount ?? 0,
          })),
        },
        executionCostTypes: {
          connect: executionCostTypeOptionIds.map((id) => ({ id })),
        },
        executionCostItems: {
          create: requestedCostItems.map((item, index) => ({
            costTypeOptionId: executionCostTypeOptionIds[index],
            requestedAmount: item.requestedAmount,
          })),
        },
        members: {
          create: memberCreateData.map(
            ({
              employeeId,
              allocationPercent,
              laborCostSnapshot,
              rentCostSnapshot,
            }) => ({
              employeeId,
              allocationPercent,
              laborCostSnapshot,
              rentCostSnapshot,
            }),
          ),
        },
      } as never,
      include: includeDetail,
    });

    if (financialStructureId) {
      await tx.projectFinancialStructure.update({
        where: { id: financialStructureId },
        data: { initiationId: createdInitiation.id },
      });
    }

    return createdInitiation;
  });

  return employeeCompensationResponse(
    serializeProjectInitiationPayload(
      projectId,
      serializeInitiation(created as Record<string, unknown> as never),
    ),
  );
}
