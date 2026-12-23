"use client";

import { Button, Flex, Form, Radio } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import {
  WorkItemFormFields,
  getDefaultWorkItemReviewerId,
  type BriefEmployee,
  type WorkItemType,
} from "@/components/project-detail/BriefForm";
import type { ProjectBriefWorkItem } from "@/components/project-detail/ProjectBriefProgressContent";
import { getDefaultSubmissionEnabled } from "@/lib/work-item-defaults";
import { useSubmitLock } from "@/hooks/useSubmitLock";

export type WorkItemEditPayload = {
  status: "pending" | "in_progress" | "paused" | "completed";
  type: WorkItemType;
  submissionEnabled: boolean;
  sourceFilePolicy: "REQUIRED" | "OPTIONAL";
  title: string;
  description: string;
  reviewerId: string;
  assigneeId?: string;
  firstDraftAt?: string;
  revisionAt?: string;
  finalAt: string;
};

type FormValues = Omit<
  WorkItemEditPayload,
  "firstDraftAt" | "revisionAt" | "finalAt"
> & {
  firstDraftAt?: Dayjs;
  revisionAt?: Dayjs;
  finalAt: Dayjs;
};

export type WorkItemEditEmployee = BriefEmployee;

type Props = {
  workItem?: ProjectBriefWorkItem;
  employees?: WorkItemEditEmployee[];
  projectOwnerId?: string | null;
  onCancel: () => void;
  onSubmit: (payload: WorkItemEditPayload) => Promise<void> | void;
};

const WorkItemEditForm = ({
  workItem,
  employees = [],
  projectOwnerId,
  onCancel,
  onSubmit,
}: Props) => {
  const [form] = Form.useForm<FormValues>();
  const { submitting, runWithSubmitLock } = useSubmitLock();

  return (
    <Form<FormValues>
      form={form}
      layout="vertical"
      className="work-item-edit-form"
      initialValues={{
        status: (["pending", "in_progress", "paused", "completed"] as const).includes(workItem?.status as WorkItemEditPayload["status"])
          ? workItem?.status as WorkItemEditPayload["status"]
          : "pending",
        type: (["DESIGN", "COPY", "PROJECT_MANAGEMENT", "NEW_MEDIA"] as const).includes(workItem?.type as WorkItemType)
          ? workItem?.type as WorkItemType
          : "DESIGN",
        submissionEnabled: workItem?.submissionEnabled ?? getDefaultSubmissionEnabled(workItem?.type ?? "DESIGN"),
        title: workItem?.title ?? "",
        sourceFilePolicy: workItem?.sourceFilePolicy ?? (!workItem || workItem.type === "DESIGN" ? "REQUIRED" : "OPTIONAL"),
        description: workItem?.description ?? "",
        reviewerId:
          workItem?.reviewer?.id ??
          getDefaultWorkItemReviewerId(employees, (workItem?.type ?? "DESIGN") as WorkItemType, projectOwnerId),
        assigneeId: workItem?.assignee?.id,
        firstDraftAt: workItem?.firstDraftAt
          ? dayjs(workItem.firstDraftAt)
          : undefined,
        revisionAt: workItem?.revisionAt
          ? dayjs(workItem.revisionAt)
          : undefined,
        finalAt: workItem?.finalAt ? dayjs(workItem.finalAt) : undefined,
      }}
      onFinish={(values) =>
        runWithSubmitLock(() =>
          onSubmit({
            ...values,
            title: values.title.trim(),
            description: values.description.trim(),
            firstDraftAt: values.firstDraftAt?.format("YYYY-MM-DD"),
            revisionAt: values.revisionAt?.format("YYYY-MM-DD"),
            finalAt: values.finalAt.format("YYYY-MM-DD"),
          }),
        )
      }
    >
      <div className="work-item-edit-form-scroll">
        <WorkItemFormFields employees={employees} projectOwnerId={projectOwnerId} allowExistingEmptyDescription={Boolean(workItem && !workItem.description.trim())} />
        {workItem ? <Form.Item label="状态" name="status" rules={[{ required: true, message: "请选择工作项状态" }]}>
          <Radio.Group optionType="button" options={[
            { label: "待推进", value: "pending" },
            { label: "进行中", value: "in_progress" },
            { label: "暂停", value: "paused" },
            { label: "已完成", value: "completed" },
          ]} />
        </Form.Item> : null}
      </div>
      <Flex className="work-item-edit-form-actions" justify="flex-end" gap={8}>
        <Button onClick={onCancel}>取消</Button>
        <Button
          type="primary"
          htmlType="submit"
          loading={submitting}
          disabled={submitting}
        >
          {workItem ? "保存" : "添加"}
        </Button>
      </Flex>
    </Form>
  );
};

export default WorkItemEditForm;
