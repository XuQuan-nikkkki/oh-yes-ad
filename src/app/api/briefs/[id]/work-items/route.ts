import { getDefaultSubmissionEnabled } from "@/lib/work-item-defaults";
import { NextRequest } from "next/server";
import { sanitizeRequestBody } from "@/lib/sanitize-request-body";
import {
  requireAuthenticatedEmployee,
  requireProjectWritePermission,
} from "@/lib/api-permissions";
import { prisma } from "@/lib/prisma";
import { parseImageAttachments } from "@/lib/image-attachments";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const parseDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const isOptionalDate = (value: unknown) =>
  value == null || value === "" || (typeof value === "string" && DATE_PATTERN.test(value));

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireProjectWritePermission();
  if (denied) return denied;
  const auth = await requireAuthenticatedEmployee();
  if (auth.response || !auth.employee) return auth.response;

  const { id: briefId } = await params;
  const body = await sanitizeRequestBody(req);
  const images = parseImageAttachments(body?.images ?? []);
  if (!images) return new Response("工作项图片无效", { status: 400 });
  if (body?.submissionEnabled !== undefined && typeof body.submissionEnabled !== "boolean") {
    return new Response("提交内容选项无效", { status: 400 });
  }
  if (!body || !["REQUIRED", "OPTIONAL"].includes(String(body.sourceFilePolicy))) {
    return new Response("请选择是否必须提交源文件", { status: 400 });
  }
  if (
    !body ||
    !["DESIGN", "COPY", "PROJECT_MANAGEMENT", "NEW_MEDIA"].includes(String(body.type)) ||
    typeof body.title !== "string" ||
    !body.title.trim() ||
    (body.description != null && typeof body.description !== "string") ||
    typeof body.reviewerId !== "string" ||
    !body.reviewerId ||
    !isOptionalDate(body.firstDraftAt) ||
    !isOptionalDate(body.revisionAt) ||
    typeof body.finalAt !== "string" ||
    !DATE_PATTERN.test(body.finalAt)
  ) {
    return new Response("工作项数据不完整", { status: 400 });
  }

  const brief = await prisma.brief.findUnique({
    where: { id: briefId },
    select: {
      id: true,
      status: true,
      workItems: { select: { assigneeId: true } },
    },
  });
  if (!brief) return new Response("需求单不存在", { status: 404 });

  const assigneeId =
    typeof body.assigneeId === "string" && body.assigneeId
      ? body.assigneeId
      : undefined;
  const employeeIds = Array.from(
    new Set([body.reviewerId, assigneeId].filter(Boolean) as string[]),
  );
  const employees = await prisma.employee.findMany({
    where: { id: { in: employeeIds } },
    select: { id: true },
  });
  if (employees.length !== employeeIds.length) {
    return new Response("审核人或执行人不存在", { status: 400 });
  }
  const allAssigned =
    Boolean(assigneeId) &&
    brief.workItems.every((item) => Boolean(item.assigneeId));
  const workItem = await prisma.$transaction(async (tx) => {
    const created = await tx.workItem.create({
      data: {
        type: body.type,
        submissionEnabled: body.submissionEnabled ?? getDefaultSubmissionEnabled(body.type),
        sourceFilePolicy: body.sourceFilePolicy,
        title: body.title.trim(),
        description: typeof body.description === "string" ? body.description.trim() : "",
        images: { create: images.map((image, sortOrder) => ({ ...image, sortOrder })) },
        briefId,
        reviewerId: body.reviewerId,
        assigneeId,
        creatorId: auth.employee.id,
        firstDraftAt:
          typeof body.firstDraftAt === "string" && body.firstDraftAt
            ? parseDate(body.firstDraftAt)
            : null,
        revisionAt:
          typeof body.revisionAt === "string" && body.revisionAt
            ? parseDate(body.revisionAt)
            : null,
        finalAt: parseDate(body.finalAt),
        assignmentChanges: assigneeId
          ? {
              create: {
                toAssigneeId: assigneeId,
                changedById: auth.employee.id,
              },
            }
          : undefined,
      },
      select: { id: true },
    });
    await tx.brief.update({
      where: { id: briefId },
      data: {
        status: ["paused", "completed"].includes(brief.status)
          ? brief.status
          : allAssigned
            ? "in_progress"
            : "waiting_assignment",
      },
    });
    return created;
  });

  return Response.json(workItem, { status: 201 });
}
