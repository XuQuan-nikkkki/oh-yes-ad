import { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  requireFinanceOrAdminPermission,
  requireProjectWritePermission,
  requireAuthenticatedEmployee,
} from "@/lib/api-permissions";
import { canViewEmployeeCompensation, hideEmployeeCompensation } from "@/lib/employee-compensation-permissions";
import { DEFAULT_COLOR } from "@/lib/constants";
import { getProjectOutsourceTotal } from "@/lib/project-outsource";
import { sumRentCostSnapshots } from "@/lib/project-cost-totals";
import { computeInitiationEstimatedAgencyFee } from "@/lib/prisma/project-initiation";
import { toSerializableNumber } from "@/lib/toSerializableNumber";
import { toNullableDecimal } from "@/lib/toNullableDecimal";
import type { NullableSelectOptionValue } from "@/types/selectOption";

const ownerPublicSelect = {
  id: true,
  name: true,
  functionOption: {
    select: {
      value: true,
      color: true,
    },
  },
  employmentStatusOption: {
    select: {
      value: true,
      color: true,
    },
  },
} as const;

const employeeCostSelect = {
  id: true,
  name: true,
  salary: true,
  socialSecurity: true,
  providentFund: true,
  functionOption: {
    select: {
      value: true,
      color: true,
    },
  },
  employmentStatusOption: {
    select: {
      value: true,
      color: true,
    },
  },
} as const;

const toProjectTypeCode = (value?: string | null) => {
  if (!value) return null;
  if (value === "客户项目") return "CLIENT";
  if (value === "内部项目") return "INTERNAL";
  return value;
};

const parseSelectOptionInput = (value: unknown) => {
  if (typeof value === "string") {
    const normalized = value.trim();
    return {
      value: normalized || null,
      color: null as string | null,
    };
  }
  if (value && typeof value === "object") {
    const candidateValue =
      "value" in value && typeof value.value === "string"
        ? value.value.trim()
        : "";
    const candidateColor =
      "color" in value && typeof value.color === "string"
        ? value.color.trim()
        : "";
    return {
      value: candidateValue || null,
      color: candidateColor || null,
    };
  }
  return {
    value: null as string | null,
    color: null as string | null,
  };
};

const upsertSelectOption = async (field: string, value: unknown) => {
  const parsed = parseSelectOptionInput(value);
  const normalized = parsed.value ?? "";
  if (!normalized) return null;

  const option = await prisma.selectOption.upsert({
    where: {
      field_value: {
        field,
        value: normalized,
      },
    },
    create: {
      field,
      value: normalized,
      color: parsed.color ?? DEFAULT_COLOR,
    },
    update: {},
  });

  return option.id;
};

type EmployeePayload = {
  functionOption?: NullableSelectOptionValue;
  employmentStatusOption?: NullableSelectOptionValue;
} & Record<string, unknown>;
type ProjectTaskPayload = {
  statusOption?: NullableSelectOptionValue;
  owner?: EmployeePayload | null;
  plannedWorkEntries?: Array<
    Record<string, unknown> & {
      yearOption?: NullableSelectOptionValue;
      weekNumberOption?: NullableSelectOptionValue;
    }
  >;
} & Record<string, unknown>;
type ProjectSegmentPayload = {
  statusOption?: NullableSelectOptionValue;
  projectTasks?: ProjectTaskPayload[];
} & Record<string, unknown>;
type ProjectMilestonePayload = {
  startAt?: string | Date | null;
  endAt?: string | Date | null;
  datePrecision?: string | null;
  date?: string | null;
  typeOption?: NullableSelectOptionValue;
  methodOption?: NullableSelectOptionValue;
  internalParticipants?: EmployeePayload[];
} & Record<string, unknown>;
type ProjectCostEstimationMemberPayload = {
  id: string;
  estimationId?: string;
  costEstimationId?: string;
  initiationId?: string;
  employeeId: string;
  allocationPercent: number;
  laborCostSnapshot: number;
  rentCostSnapshot: number;
  employee?: EmployeePayload | null;
} & Record<string, unknown>;
type ProjectCostEstimationPayload = {
  id: string;
  projectId: string;
  owner?: EmployeePayload | null;
  version: number;
  type?: "planning" | "baseline";
  estimatedDuration: number;
  clientBudget?: string | null;
  contractAmount?: number | null;
  totalLaborCost: number;
  outsourceItems?: Array<{
    id: string;
    type: string;
    amount: number;
  }>;
  otherExecutionCostRemark?: string | null;
  executionCostTypes?: NullableSelectOptionValue[];
  executionCostItems?: Array<{
    id: string;
    costTypeOptionId: string;
    requestedAmount: number | null;
    costTypeOption?: NullableSelectOptionValue;
  }>;
  members?: ProjectCostEstimationMemberPayload[];
} & Record<string, unknown>;
type ProjectManualCostPayload = {
  agencyFeeAmount?: number | string | null;
  agencyFeeRemark?: string | null;
  outsourceAmount?: number | string | null;
  outsourceRemark?: string | null;
  laborAmount?: number | string | null;
  laborRemark?: string | null;
  rentAmount?: number | string | null;
  rentRemark?: string | null;
  middleOfficeAmount?: number | string | null;
  middleOfficeRemark?: string | null;
  executionAmount?: number | string | null;
  executionRemark?: string | null;
} & Record<string, unknown>;
type ProjectPayload = {
  costSourceMode?: "AUTO" | "MANUAL";
  typeOption?: NullableSelectOptionValue;
  statusOption?: NullableSelectOptionValue;
  stageOption?: NullableSelectOptionValue;
  owner?: EmployeePayload | null;
  members?: EmployeePayload[];
  milestones?: ProjectMilestonePayload[];
  segments?: ProjectSegmentPayload[];
  costEstimations?: ProjectCostEstimationPayload[];
  initiations?: ProjectCostEstimationPayload[];
  manualCost?: ProjectManualCostPayload | null;
} & Record<string, unknown>;

const normalizeNullableRemark = (value: unknown) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
};

const MANUAL_COST_FIELDS = [
  "agencyFee",
  "outsource",
  "labor",
  "rent",
  "middleOffice",
  "execution",
] as const;
const MANUAL_COST_PATCH_KEYS = new Set(["costSourceMode", "manualCost"]);

const isManualCostPatch = (body: Record<string, unknown>) =>
  Object.prototype.hasOwnProperty.call(body, "manualCost") &&
  Object.keys(body).every((key) => MANUAL_COST_PATCH_KEYS.has(key));

const serializeManualCost = (manualCost: ProjectManualCostPayload | null | undefined) => {
  if (!manualCost) return null;
  return {
    agencyFeeAmount: toSerializableNumber(manualCost.agencyFeeAmount),
    agencyFeeRemark: manualCost.agencyFeeRemark ?? null,
    outsourceAmount: toSerializableNumber(manualCost.outsourceAmount),
    outsourceRemark: manualCost.outsourceRemark ?? null,
    laborAmount: toSerializableNumber(manualCost.laborAmount),
    laborRemark: manualCost.laborRemark ?? null,
    rentAmount: toSerializableNumber(manualCost.rentAmount),
    rentRemark: manualCost.rentRemark ?? null,
    middleOfficeAmount: toSerializableNumber(manualCost.middleOfficeAmount),
    middleOfficeRemark: manualCost.middleOfficeRemark ?? null,
    executionAmount: toSerializableNumber(manualCost.executionAmount),
    executionRemark: manualCost.executionRemark ?? null,
  };
};

const toManualCostData = (value: unknown) => {
  if (!value || typeof value !== "object") return null;

  const manualCost = value as Record<string, unknown>;
  const data = {
    agencyFeeAmount: toNullableDecimal(manualCost.agencyFeeAmount),
    agencyFeeRemark: normalizeNullableRemark(manualCost.agencyFeeRemark),
    outsourceAmount: toNullableDecimal(manualCost.outsourceAmount),
    outsourceRemark: normalizeNullableRemark(manualCost.outsourceRemark),
    laborAmount: toNullableDecimal(manualCost.laborAmount),
    laborRemark: normalizeNullableRemark(manualCost.laborRemark),
    rentAmount: toNullableDecimal(manualCost.rentAmount),
    rentRemark: normalizeNullableRemark(manualCost.rentRemark),
    middleOfficeAmount: toNullableDecimal(manualCost.middleOfficeAmount),
    middleOfficeRemark: normalizeNullableRemark(manualCost.middleOfficeRemark),
    executionAmount: toNullableDecimal(manualCost.executionAmount),
    executionRemark: normalizeNullableRemark(manualCost.executionRemark),
  };

  const hasValue = MANUAL_COST_FIELDS.some((field) => {
    const amount = data[`${field}Amount` as keyof typeof data];
    const remark = data[`${field}Remark` as keyof typeof data];
    return amount !== null || remark !== null;
  });

  return hasValue ? data : null;
};

const projectCostEstimationSelect = {
  id: true,
  projectId: true,
  owner: {
    select: ownerPublicSelect,
  },
  version: true,
  estimatedDuration: true,
  clientBudget: true,
  totalLaborCost: true,
  agencyFeeRate: true,
  outsourceRemark: true,
  outsourceItems: {
    select: {
      id: true,
      type: true,
      amount: true,
    },
    orderBy: { createdAt: "asc" as const },
  },
  otherExecutionCostRemark: true,
  createdAt: true,
  updatedAt: true,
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
  members: {
    select: {
      id: true,
      costEstimationId: true,
      employeeId: true,
      allocationPercent: true,
      laborCostSnapshot: true,
      rentCostSnapshot: true,
      createdAt: true,
      updatedAt: true,
      employee: {
        select: employeeCostSelect,
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

const projectInitiationSelect = {
  id: true,
  projectId: true,
  owner: {
    select: ownerPublicSelect,
  },
  version: true,
  estimatedDuration: true,
  contractAmount: true,
  totalLaborCost: true,
  agencyFeeRate: true,
  outsourceRemark: true,
  outsourceItems: {
    select: {
      id: true,
      type: true,
      amount: true,
    },
    orderBy: { createdAt: "asc" as const },
  },
  otherExecutionCostRemark: true,
  createdAt: true,
  updatedAt: true,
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
        select: employeeCostSelect,
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

const serializeEmployee = (employee: EmployeePayload) => ({
  ...employee,
  function: employee.functionOption?.value ?? null,
  employmentStatus: employee.employmentStatusOption?.value ?? null,
});

const parseBudgetToNumber = (value: unknown) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/,/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

const computeEstimatedAgencyFee = (estimation?: {
  agencyFeeRate?: unknown;
  clientBudget?: unknown;
} | null) => {
  if (!estimation) return null;
  const rate = Number(estimation.agencyFeeRate ?? 0);
  const budget = parseBudgetToNumber(estimation.clientBudget);
  if (!Number.isFinite(rate) || budget === null) return null;
  if (rate <= 0 || budget <= 0) return null;
  return (rate / 100) * budget;
};

const serializePlanningCostEstimation = (
  estimation: ProjectCostEstimationPayload,
) => ({
  ...estimation,
  totalRentCost: sumRentCostSnapshots(estimation.members),
  type: "planning" as const,
  estimatedAgencyFee: computeEstimatedAgencyFee(estimation),
  outsourceCost: getProjectOutsourceTotal(estimation.outsourceItems),
  owner: estimation.owner ? serializeEmployee(estimation.owner) : null,
  executionCostTypes: Array.isArray(estimation.executionCostTypes)
    ? estimation.executionCostTypes
    : [],
  members: Array.isArray(estimation.members)
    ? estimation.members.map((member) => ({
        ...member,
        estimationId:
          "costEstimationId" in member ? member.costEstimationId : undefined,
        employee: member.employee ? serializeEmployee(member.employee) : null,
      }))
    : [],
});

const serializeInitiation = (initiation: ProjectCostEstimationPayload) => ({
  ...initiation,
  totalRentCost: sumRentCostSnapshots(initiation.members),
  type: "baseline" as const,
  contractAmount: toSerializableNumber(initiation.contractAmount),
  estimatedAgencyFee: computeInitiationEstimatedAgencyFee(initiation),
  outsourceCost: getProjectOutsourceTotal(initiation.outsourceItems),
  owner: initiation.owner ? serializeEmployee(initiation.owner) : null,
  executionCostTypes: Array.isArray(initiation.executionCostTypes)
    ? initiation.executionCostTypes
    : [],
  members: Array.isArray(initiation.members)
    ? initiation.members.map((member) => ({
        ...member,
        estimationId: "initiationId" in member ? member.initiationId : undefined,
        employee: member.employee ? serializeEmployee(member.employee) : null,
      }))
    : [],
});

const serializeProject = (project: ProjectPayload) => {
  const { costEstimations, initiations, ...baseProject } = project;

  return {
    ...baseProject,
    type: toProjectTypeCode(baseProject.typeOption?.value),
    status: baseProject.statusOption?.value ?? null,
    stage: baseProject.stageOption?.value ?? null,
    owner: baseProject.owner ? serializeEmployee(baseProject.owner) : null,
    members: Array.isArray(baseProject.members)
      ? baseProject.members.map((member) => serializeEmployee(member))
      : [],
    milestones: Array.isArray(baseProject.milestones)
      ? baseProject.milestones.map((milestone) => ({
          ...milestone,
          date: milestone.startAt ?? null,
          type: milestone.typeOption?.value ?? null,
          method: milestone.methodOption?.value ?? null,
          internalParticipants: Array.isArray(milestone.internalParticipants)
            ? milestone.internalParticipants.map((participant) =>
                serializeEmployee(participant),
              )
            : [],
        }))
      : [],
    segments: Array.isArray(baseProject.segments)
      ? baseProject.segments.map((segment) => ({
          ...segment,
          status: segment.statusOption?.value ?? null,
          dueDate: segment.endDate ?? null,
          projectTasks: Array.isArray(segment.projectTasks)
            ? segment.projectTasks.map((task) => ({
                ...task,
                status: task.statusOption?.value ?? null,
                owner: task.owner ? serializeEmployee(task.owner) : null,
                plannedWorkEntries: Array.isArray(task.plannedWorkEntries)
                  ? task.plannedWorkEntries.map((entry) => {
                      const year = Number(entry.yearOption?.value);
                      const weekNumber = Number(entry.weekNumberOption?.value);
                      return {
                        ...entry,
                        year: Number.isFinite(year) ? year : null,
                        weekNumber: Number.isFinite(weekNumber)
                          ? weekNumber
                          : null,
                      };
                    })
                  : [],
              }))
            : [],
        }))
      : [],
    costSourceMode: baseProject.costSourceMode ?? "AUTO",
    manualCost: serializeManualCost(baseProject.manualCost),
    latestCostEstimation: Array.isArray(costEstimations)
      ? costEstimations[0]
        ? serializePlanningCostEstimation(costEstimations[0])
        : null
      : null,
    latestInitiation: Array.isArray(initiations)
      ? initiations[0]
        ? serializeInitiation(initiations[0])
        : null
      : null,
    initiations: Array.isArray(initiations)
      ? initiations.map((item) => serializeInitiation(item))
      : [],
  };
};

const projectDetailInclude = {
  client: true,
  typeOption: true,
  statusOption: true,
  stageOption: true,
  owner: {
    select: ownerPublicSelect,
  },
  vendors: {
    select: {
      id: true,
      name: true,
    },
  },
  members: {
    select: {
      id: true,
      name: true,
      salary: true,
      socialSecurity: true,
      providentFund: true,
      workstationCost: true,
      utilityCost: true,
      functionOption: {
        select: {
          value: true,
          color: true,
        },
      },
      employmentStatusOption: {
        select: {
          value: true,
          color: true,
        },
      },
    },
  },
  milestones: {
    select: {
      id: true,
      name: true,
      typeOption: {
        select: {
          id: true,
          value: true,
          color: true,
        },
      },
      startAt: true,
      endAt: true,
      datePrecision: true,
      location: true,
      detail: true,
      methodOption: {
        select: {
          value: true,
          color: true,
        },
      },
      internalParticipants: {
        select: {
          id: true,
          name: true,
          functionOption: {
            select: {
              value: true,
              color: true,
            },
          },
          employmentStatusOption: {
            select: {
              value: true,
              color: true,
            },
          },
        },
      },
      vendorParticipants: {
        select: {
          id: true,
          name: true,
          contactName: true,
        },
      },
      clientParticipants: {
        select: {
          id: true,
          name: true,
          title: true,
        },
      },
    },
    orderBy: { startAt: "asc" as const },
  },
  segments: {
    select: {
      id: true,
      name: true,
      statusOption: {
        select: {
          id: true,
          value: true,
          color: true,
        },
      },
      startDate: true,
      endDate: true,
      owner: {
        select: {
          id: true,
          name: true,
        },
      },
      projectTasks: {
        select: {
          id: true,
          name: true,
          statusOption: {
            select: {
              id: true,
              value: true,
              color: true,
            },
          },
          segmentId: true,
          owner: {
            select: {
              id: true,
              name: true,
              functionOption: {
                select: {
                  value: true,
                  color: true,
                },
              },
              employmentStatusOption: {
                select: {
                  value: true,
                  color: true,
                },
              },
            },
          },
          dueDate: true,
          plannedWorkEntries: {
            select: {
              id: true,
              yearOption: {
                select: {
                  value: true,
                },
              },
              weekNumberOption: {
                select: {
                  value: true,
                },
              },
              plannedDays: true,
              monday: true,
              tuesday: true,
              wednesday: true,
              thursday: true,
              friday: true,
              saturday: true,
              sunday: true,
            },
          },
        },
      },
    },
  },
  actualWorkEntries: {
    select: {
      id: true,
      title: true,
      startDate: true,
      endDate: true,
      employee: {
        select: {
          id: true,
          name: true,
          salary: true,
          socialSecurity: true,
          providentFund: true,
          workstationCost: true,
          utilityCost: true,
          compensationHistories: {
            select: {
              id: true,
              salary: true,
              socialSecurity: true,
              providentFund: true,
              workstationCost: true,
              utilityCost: true,
              changeReason: true,
              effectiveDate: true,
            },
            orderBy: [{ effectiveDate: "asc" as const }, { changedAt: "asc" as const }],
          },
          functionOption: {
            select: {
              value: true,
              color: true,
            },
          },
        },
      },
    },
    orderBy: { startDate: "desc" as const },
  },
  manualCost: true,
  costEstimations: {
    select: projectCostEstimationSelect,
    orderBy: { version: "desc" as const },
    take: 1,
  },
  initiations: {
    select: projectInitiationSelect,
    orderBy: { version: "desc" as const },
  },
  briefs: {
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      createdAt: true,
      images: {
        select: { id: true, url: true, name: true, sortOrder: true },
        orderBy: { sortOrder: "asc" as const },
      },
      owner: { select: { id: true, name: true } },
      creator: { select: { id: true, name: true } },
      workItems: {
        select: {
          id: true,
          type: true,
          submissionEnabled: true,
          status: true,
          sourceFilePolicy: true,
          title: true,
          description: true,
          images: {
            select: { id: true, url: true, name: true, sortOrder: true },
            orderBy: { sortOrder: "asc" as const },
          },
          firstDraftAt: true,
          revisionAt: true,
          finalAt: true,
          reviewer: { select: { id: true, name: true } },
          assignee: { select: { id: true, name: true } },
          assignmentChanges: {
            select: {
              id: true,
              fromAssignee: { select: { id: true, name: true } },
              toAssignee: { select: { id: true, name: true } },
              changedBy: { select: { id: true, name: true } },
              remarks: true,
              changedAt: true,
            },
            orderBy: { changedAt: "asc" as const },
          },
          plannedWorkEntries: {
            select: {
              id: true,
              yearOption: {
                select: { id: true, value: true, color: true },
              },
              weekNumberOption: {
                select: { id: true, value: true, color: true },
              },
              plannedDays: true,
              monday: true,
              tuesday: true,
              wednesday: true,
              thursday: true,
              friday: true,
              saturday: true,
              sunday: true,
              updatedAt: true,
            },
            orderBy: { createdAt: "asc" as const },
          },
          submissions: {
            select: {
              id: true,
              versionNumber: true,
              versionTitle: true,
              contentText: true,
              isFinal: true,
              submittedBy: { select: { id: true, name: true } },
              submittedAt: true,
              updatedAt: true,
              resources: {
                select: {
                  id: true,
                  kind: true,
                  url: true,
                  name: true,
                  mimeType: true,
                  thumbnailUrl: true,
                  sortOrder: true,
                  uploadedBy: { select: { id: true, name: true } },
                  updatedAt: true,
                },
                orderBy: { sortOrder: "asc" as const },
              },
              feedback: {
                select: {
                  id: true,
                  content: true,
                  recordedBy: { select: { id: true, name: true } },
                  recordedAt: true,
                  updatedAt: true,
                  images: {
                    select: {
                      id: true,
                      url: true,
                      name: true,
                      sortOrder: true,
                    },
                    orderBy: { sortOrder: "asc" as const },
                  },
                  adjustmentItems: {
                    select: {
                      id: true,
                      title: true,
                      content: true,
                      sortOrder: true,
                      images: {
                        select: {
                          id: true,
                          url: true,
                          name: true,
                          sortOrder: true,
                        },
                        orderBy: { sortOrder: "asc" as const },
                      },
                    },
                    orderBy: { sortOrder: "asc" as const },
                  },
                },
              },
              adjustmentChecks: {
                select: {
                  id: true,
                  adjustmentItemId: true,
                  checkedBy: { select: { id: true, name: true } },
                  checkedAt: true,
                },
              },
            },
            orderBy: { versionNumber: "desc" as const },
          },
        },
        orderBy: { createdAt: "asc" as const },
      },
    },
    orderBy: { createdAt: "desc" as const },
  },
} as const;

export async function GET(req: Request) {
  const { employee: viewer, response } = await requireAuthenticatedEmployee();
  if (response) return response;
  const { pathname } = new URL(req.url);
  const id = pathname.split("/").pop();

  if (!id) {
    return new Response("Missing ID", { status: 400 });
  }

  const project = await prisma.project.findUnique({
    where: { id },
    include: projectDetailInclude as never,
  });

  if (!project) {
    return new Response("Not Found", { status: 404 });
  }

  const result = serializeProject(project as ProjectPayload);
  return Response.json(canViewEmployeeCompensation(viewer) ? result : hideEmployeeCompensation(result));
}

export async function PATCH(req: Request) {
  const { pathname } = new URL(req.url);
  const id = pathname.split("/").pop();

  if (!id) {
    return new Response("Missing ID", { status: 400 });
  }

  const body = (await req.json()) as Record<string, unknown>;
  const denied = isManualCostPatch(body)
    ? await requireFinanceOrAdminPermission()
    : await requireProjectWritePermission();
  if (denied) return denied;

  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const [typeOptionId, statusOptionId, stageOptionId] = await Promise.all([
    has("type")
      ? upsertSelectOption("project.type", body.type ?? null)
      : Promise.resolve(undefined),
    has("status")
      ? upsertSelectOption("project.status", body.status ?? null)
      : Promise.resolve(undefined),
    has("stage")
      ? upsertSelectOption("project.stage", body.stage ?? null)
      : Promise.resolve(undefined),
  ]);
  const manualCostData = has("manualCost")
    ? toManualCostData(body.manualCost)
    : undefined;

  const project = await prisma.$transaction(async (tx) => {
    if (has("manualCost") && manualCostData === null) {
      const txClient = tx as unknown as PrismaClient;
      await txClient.projectManualCost.deleteMany({
        where: { projectId: id },
      });
    }

    const projectData = {
      ...(has("type") ? { typeOptionId: typeOptionId ?? null } : {}),
      ...(has("status") ? { statusOptionId: statusOptionId ?? null } : {}),
      ...(has("stage") ? { stageOptionId: stageOptionId ?? null } : {}),
      ...(has("costSourceMode")
        ? {
            costSourceMode:
              body.costSourceMode === "MANUAL" ? "MANUAL" : "AUTO",
          }
        : {}),
      ...(manualCostData
        ? {
            manualCost: {
              upsert: {
                create: manualCostData,
                update: manualCostData,
              },
            },
          }
        : {}),
    };

    return tx.project.update({
      where: { id },
      data: projectData as never,
      include: {
        client: true,
        typeOption: true,
        statusOption: true,
        stageOption: true,
        manualCost: true,
        owner: {
          select: ownerPublicSelect,
        },
      } as never,
    });
  });

  return Response.json(serializeProject(project as ProjectPayload));
}
