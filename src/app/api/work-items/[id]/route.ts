import { NextRequest } from "next/server";
import { sanitizeRequestBody } from "@/lib/sanitize-request-body";
import {
  requireAuthenticatedEmployee,
  requireProjectWritePermission,
} from "@/lib/api-permissions";
import { prisma } from "@/lib/prisma";
import { briefInclude, workItemInclude } from "@/lib/brief-query";
import { getWorkItemStatusError } from "@/lib/work-item-status";
import { parseImageAttachments } from "@/lib/image-attachments";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const parseDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const isOptionalDate = (value: unknown) =>
  value == null || value === "" || (typeof value === "string" && DATE_PATTERN.test(value));

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedEmployee();
  if (auth.response) return auth.response;

  const { id } = await params;
  const workItem = await prisma.workItem.findUnique({
    where: { id },
    include: {
      ...workItemInclude,
      brief: {
        select: { id: true, title: true, project: briefInclude.project },
      },
    },
  });
  if (!workItem) return new Response("工作项不存在", { status: 404 });
  return Response.json(workItem);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireProjectWritePermission();
  if (denied) return denied;
  const auth = await requireAuthenticatedEmployee();
  if (auth.response || !auth.employee) return auth.response;

  const { id } = await params;
  const body = await sanitizeRequestBody(req);
  const images = body?.images === undefined ? undefined : parseImageAttachments(body.images);
  if (images === null) return new Response("工作项图片无效", { status: 400 });
  if (body?.submissionEnabled !== undefined && typeof body.submissionEnabled !== "boolean") {
    return new Response("提交内容选项无效", { status: 400 });
  }
  if (body?.status !== undefined && !["pending", "in_progress", "paused", "completed"].includes(body.status)) {
    return new Response("工作项状态无效", { status: 400 });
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

  const workItem = await prisma.workItem.findUnique({
    where: { id },
    select: { id: true, briefId: true, assigneeId: true, brief: { select: { status: true } } },
  });
  if (!workItem) return new Response("工作项不存在", { status: 404 });

  const assigneeId =
    typeof body.assigneeId === "string" && body.assigneeId
      ? body.assigneeId
      : undefined;
  if (workItem.assigneeId && !assigneeId) {
    return new Response("已指派的工作项不能清空执行人，请改派给其他人", { status: 400 });
  }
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
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.workItem.findUnique({
        where: { id },
        select: {
          status: true,
          submissionEnabled: true,
          sourceFilePolicy: true,
          submissions: { select: { isFinal: true, contentText: true, resources: { select: { kind: true, url: true } } } },
        },
      });
      if (!current) return new Response("工作项不存在", { status: 404 });
      if (body.status !== undefined && body.status !== current.status) {
        const statusError = getWorkItemStatusError({
          ...current,
          submissionEnabled: body.submissionEnabled ?? current.submissionEnabled,
          sourceFilePolicy: body.sourceFilePolicy,
        }, body.status);
        if (statusError) return new Response(statusError, { status: 409 });
      }
      await tx.workItem.update({
        where: { id },
        data: {
          type: body.type,
          submissionEnabled: body.submissionEnabled,
          sourceFilePolicy: body.sourceFilePolicy,
          status: body.status,
          title: body.title.trim(),
          description: typeof body.description === "string" ? body.description.trim() : "",
          reviewerId: body.reviewerId,
          assigneeId,
          firstDraftAt:
            typeof body.firstDraftAt === "string" && body.firstDraftAt
              ? parseDate(body.firstDraftAt)
              : null,
          revisionAt:
            typeof body.revisionAt === "string" && body.revisionAt
              ? parseDate(body.revisionAt)
              : null,
          finalAt: parseDate(body.finalAt),
        },
      });
      if (images) {
        await tx.workItemImage.deleteMany({ where: { workItemId: id } });
        if (images.length) await tx.workItemImage.createMany({ data: images.map((image, sortOrder) => ({ ...image, workItemId: id, sortOrder })) });
      }
      if (workItem.assigneeId !== assigneeId) {
        if (assigneeId) {
          await tx.workItemAssignmentChange.create({
            data: {
              workItemId: id,
              fromAssigneeId: workItem.assigneeId,
              toAssigneeId: assigneeId,
              changedById: auth.employee.id,
            },
          });
        }
      }

      const remaining = await tx.workItem.findMany({
        where: { briefId: workItem.briefId },
        select: { assigneeId: true },
      });
      await tx.brief.update({
        where: { id: workItem.briefId },
        data: {
          status: ["paused", "completed"].includes(workItem.brief.status)
            ? workItem.brief.status
            : remaining.every((item) => Boolean(item.assigneeId))
              ? "in_progress"
              : "waiting_assignment",
        },
      });
      return Response.json({ id });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2034") {
      return new Response("工作项内容已发生变化，请刷新后重试", { status: 409 });
    }
    throw error;
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireProjectWritePermission();
  if (denied) return denied;
  const auth = await requireAuthenticatedEmployee();
  if (auth.response || !auth.employee) return auth.response;

  const { id } = await params;
  const workItem = await prisma.workItem.findUnique({
    where: { id },
    select: {
      briefId: true,
      brief: {
        select: {
          workItems: { select: { id: true, assigneeId: true } },
          status: true,
        },
      },
    },
  });
  if (!workItem) return new Response("工作项不存在", { status: 404 });
  if (workItem.brief.workItems.length <= 1) {
    return new Response("需求单至少需要保留一个工作项", { status: 400 });
  }

  const remaining = workItem.brief.workItems.filter(
    (item) => item.id !== id,
  );
  await prisma.$transaction([
    prisma.workItem.delete({ where: { id } }),
    prisma.brief.update({
      where: { id: workItem.briefId },
      data: {
        status: ["paused", "completed"].includes(workItem.brief.status)
          ? workItem.brief.status
          : remaining.every((item) => Boolean(item.assigneeId))
            ? "in_progress"
            : "waiting_assignment",
      },
    }),
  ]);

  return new Response(null, { status: 204 });
}
