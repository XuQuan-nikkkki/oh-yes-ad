"use client";

import { useEffect, useRef, useState } from "react";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import {
  Button, Col, ConfigProvider, Collapse, DatePicker, Empty, Flex, Form, Input, Radio, Row,
  Select, Space, Steps, Tag, Typography, message,
} from "antd";
import dayjs, { type Dayjs } from "dayjs";
import zhCN from "antd/locale/zh_CN";
import { useSubmitLock } from "@/hooks/useSubmitLock";
import { getDefaultSubmissionEnabled } from "@/lib/work-item-defaults";
import { DEFAULT_COPY_REVIEWER_NAME } from "@/lib/work-item-reviewers";
import { ImageAttachmentPicker, resolveImageDrafts, type ImageDraft } from "@/components/ImageAttachmentPicker";

export type WorkItemType = "DESIGN" | "COPY" | "PROJECT_MANAGEMENT" | "NEW_MEDIA";

export type BriefWorkItemPayload = {
  id?: string;
  type: WorkItemType;
  submissionEnabled: boolean;
  sourceFilePolicy: "REQUIRED" | "OPTIONAL";
  title: string;
  description: string;
  images: Array<{ url: string; name?: string }>;
  reviewerId?: string;
  assigneeId?: string;
  firstDraftAt?: string;
  revisionAt?: string;
  finalAt?: string;
  creatorId: string;
};

export type BriefFormPayload = {
  title: string;
  description: string;
  images: Array<{ url: string; name?: string }>;
  projectId: string;
  ownerId: string;
  creatorId: string;
  workItems: BriefWorkItemPayload[];
};

type WorkItemFormValue = Omit<
  BriefWorkItemPayload,
  "creatorId" | "description" | "images" | "firstDraftAt" | "revisionAt" | "finalAt"
> & {
  uiKey: string;
  description?: string;
  images?: ImageDraft[];
  firstDraftAt?: Dayjs;
  revisionAt?: Dayjs;
  finalAt?: Dayjs;
};
export type BriefEmployee = {
  id: string;
  name: string;
  function?: string | null;
  functionOption?: { value?: string | null } | null;
  position?: string | null;
  positionOption?: { value?: string | null } | null;
  employmentStatus?: string | null;
  employmentStatusOption?: { value?: string | null } | null;
};
type FormValues = {
  title: string;
  description: string;
  images: ImageDraft[];
  clientId: string;
  projectId: string;
  ownerId: string;
  creatorId: string;
  workItems: WorkItemFormValue[];
};
type Props = {
  project: { id: string; name: string; ownerId?: string | null };
  client: { id: string; name: string };
  creator: { id: string; name: string };
  initialBrief?: {
    title: string;
    description: string;
    images?: Array<{ url: string; name?: string | null }>;
    owner?: { id: string } | null;
    creator?: { id: string; name: string } | null;
    workItems?: Array<{
      id: string;
      type: string;
      submissionEnabled?: boolean;
      sourceFilePolicy?: "REQUIRED" | "OPTIONAL";
      title: string;
      description: string;
      images?: Array<{ url: string; name?: string | null }>;
      reviewer?: { id: string } | null;
      assignee?: { id: string } | null;
      firstDraftAt?: string | null;
      revisionAt?: string | null;
      finalAt: string;
    }>;
  };
  employees?: BriefEmployee[];
  onSubmit: (payload: BriefFormPayload) => Promise<void> | void;
};

const typeMeta: Record<WorkItemType, { label: string; color: string; reviewerLabel: string }> = {
  DESIGN: { label: "设计", color: "blue", reviewerLabel: "设计审核人" },
  COPY: { label: "文案", color: "orange", reviewerLabel: "文案审核人" },
  PROJECT_MANAGEMENT: { label: "项目管理", color: "purple", reviewerLabel: "项目管理审核人" },
  NEW_MEDIA: { label: "新媒体", color: "cyan", reviewerLabel: "新媒体审核人" },
};

const buildFunctionGroupedOptions = (
  employees: BriefEmployee[],
  type: WorkItemType,
  selectedId?: string,
) => {
  const groups = new Map<string, Array<{ label: string; value: string }>>();

  employees.forEach((employee) => {
    const status = employee.employmentStatusOption?.value ?? employee.employmentStatus;
    if (status === "离职" && employee.id !== selectedId) return;

    const functionName =
      employee.functionOption?.value?.trim() ||
      employee.function?.trim() ||
      "未设置职能";
    const options = groups.get(functionName) ?? [];
    options.push({ label: employee.name, value: employee.id });
    groups.set(functionName, options);
  });

  const preferredGroups =
    type === "DESIGN"
      ? ["设计组", "品牌组", "项目组"]
      : type === "COPY"
        ? ["品牌组", "设计组", "项目组"]
        : type === "PROJECT_MANAGEMENT"
          ? ["项目组", "设计组", "品牌组"]
          : ["新媒体", "设计组", "品牌组"];

  return Array.from(groups.entries())
    .map(([label, options]) => ({
      label,
      options: options.sort((left, right) =>
        left.label.localeCompare(right.label, "zh-CN"),
      ),
    }))
    .sort((left, right) => {
      const leftIndex = preferredGroups.indexOf(left.label);
      const rightIndex = preferredGroups.indexOf(right.label);
      if (leftIndex >= 0 || rightIndex >= 0) {
        if (leftIndex < 0) return 1;
        if (rightIndex < 0) return -1;
        return leftIndex - rightIndex;
      }
      return left.label.localeCompare(right.label, "zh-CN");
    });
};

export const getDefaultWorkItemReviewerId = (
  employees: BriefEmployee[],
  type: WorkItemType,
  projectOwnerId?: string | null,
) => {
  const activeEmployees = employees.filter((employee) => {
    const status =
      employee.employmentStatusOption?.value ?? employee.employmentStatus;
    return status !== "离职";
  });
  if (type === "DESIGN") {
    return activeEmployees.find((employee) => {
      const position = employee.positionOption?.value ?? employee.position;
      return position === "美术指导";
    })?.id;
  }
  if (type === "PROJECT_MANAGEMENT") return projectOwnerId ?? undefined;
  if (type === "NEW_MEDIA") {
    return activeEmployees.find((employee) =>
      (employee.functionOption?.value ?? employee.function)?.trim() === "新媒体",
    )?.id;
  }
  if (type !== "COPY") return undefined;
  return activeEmployees.find((employee) =>
    employee.name.trim() === DEFAULT_COPY_REVIEWER_NAME &&
    (employee.functionOption?.value ?? employee.function)?.trim() === "品牌组",
  )?.id;
};

export const WorkItemFormFields = ({
  fieldName,
  employees,
  projectOwnerId,
  disabled,
  onReadingChange,
}: {
  fieldName?: number;
  projectOwnerId?: string | null;
  employees: BriefEmployee[];
  disabled?: boolean;
  onReadingChange?: (reading: boolean) => void;
}) => {
  const form = Form.useFormInstance();
  const itemName = (name: string) =>
    fieldName === undefined ? name : [fieldName, name];
  const watchName = (name: string) =>
    fieldName === undefined ? name : ["workItems", fieldName, name];
  const type =
    (Form.useWatch(watchName("type"), form) as WorkItemType | undefined) ??
    "DESIGN";
  const reviewerId = Form.useWatch(watchName("reviewerId"), form) as
    | string
    | undefined;
  const assigneeId = Form.useWatch(watchName("assigneeId"), form) as
    | string
    | undefined;
  useEffect(() => {
    const reviewerPath = fieldName === undefined
      ? "reviewerId"
      : ["workItems", fieldName, "reviewerId"];
    const typePath = fieldName === undefined
      ? "type"
      : ["workItems", fieldName, "type"];
    if (form.getFieldValue(reviewerPath) || form.isFieldTouched(reviewerPath)) return;
    const currentType = form.getFieldValue(typePath) as WorkItemType | undefined;
    if (!currentType) return;
    const defaultReviewerId = getDefaultWorkItemReviewerId(employees, currentType, projectOwnerId);
    if (defaultReviewerId) form.setFieldValue(reviewerPath, defaultReviewerId);
  }, [employees, fieldName, form, type, projectOwnerId]);
  const submissionEnabled = Form.useWatch(watchName("submissionEnabled"), form) !== false;
  const reviewerOptions = buildFunctionGroupedOptions(employees, type, reviewerId);
  const assigneeOptions = buildFunctionGroupedOptions(employees, type, assigneeId);
  return (
    <Row className="brief-work-item-form-fields" gutter={16}>
      {fieldName === undefined ? null : (
        <Form.Item name={[fieldName, "uiKey"]} hidden><Input /></Form.Item>
      )}
      <Col span={24}>
        <Typography.Text className="brief-work-item-form-section-title">基本信息</Typography.Text>
      </Col>
      <Col xs={24} md={10}>
        <Form.Item label="工作项类型" name={itemName("type")} rules={[{ required: true, message: "请选择工作项类型" }]}>
          <Radio.Group
            className="brief-work-item-type-radio"
            optionType="button"
            options={[
              { label: "设计", value: "DESIGN" },
              { label: "文案", value: "COPY" },
              { label: "项目管理", value: "PROJECT_MANAGEMENT" },
              { label: "新媒体", value: "NEW_MEDIA" },
            ]}
            onChange={(event) => {
              const nextType = event.target.value as WorkItemType;
              form.setFieldValue(watchName("submissionEnabled"), getDefaultSubmissionEnabled(nextType));
              form.setFieldValue(
                watchName("sourceFilePolicy"),
                nextType === "DESIGN" ? "REQUIRED" : "OPTIONAL",
              );
              form.setFieldValue(
                watchName("reviewerId"),
                getDefaultWorkItemReviewerId(employees, nextType, projectOwnerId),
              );
            }}
          />
        </Form.Item>
      </Col>
      <Col xs={24} md={14}>
        <Form.Item label="工作项标题" name={itemName("title")} rules={[{ required: true, whitespace: true, message: "请输入工作项标题" }]}>
          <Input placeholder="请输入工作项标题" />
        </Form.Item>
      </Col>
      <Col span={24}>
        <div className="work-item-requirements-heading">
          <Typography.Text className="brief-work-item-form-section-title">工作要求</Typography.Text>
          <div className="work-item-requirements-controls">
            <div className="work-item-submission-toggle">
              <span>是否有提交内容：</span>
              <Form.Item name={itemName("submissionEnabled")} noStyle>
                <Radio.Group aria-label="是否有提交内容" optionType="button" options={[
                  { label: "有", value: true }, { label: "无", value: false },
                ]} />
              </Form.Item>
            </div>
            <div className="work-item-source-file-toggle" hidden={!submissionEnabled}>
              <span>源文件需提交：</span>
              <Form.Item name={itemName("sourceFilePolicy")} noStyle rules={[{ required: true, message: "请选择源文件要求" }]}>
                <Radio.Group aria-label="源文件需提交" className="brief-source-file-policy-radio" optionType="button" buttonStyle="outline" options={[
                  { label: "是", value: "REQUIRED" },
                  { label: "否", value: "OPTIONAL" },
                ]} />
              </Form.Item>
            </div>
          </div>
        </div>
      </Col>
      <Col span={24}>
        <Form.Item label="工作项描述" name={itemName("description")}>
          <Input.TextArea rows={3} placeholder="请输入工作要求、内容范围及验收说明" />
        </Form.Item>
      </Col>
      <Col span={24}>
        <Form.Item label="工作项图片（可选）" name={itemName("images")}>
          <ImageAttachmentPicker disabled={disabled} onReadingChange={onReadingChange} hint="支持选择或粘贴图片，选择后自动上传；保存时关联图片。" />
        </Form.Item>
      </Col>
      <Col span={24}>
        <Typography.Text className="brief-work-item-form-section-title">人员与时间</Typography.Text>
      </Col>
      <Col xs={24} md={submissionEnabled ? 12 : 8}>
        <Form.Item
          label="审核人"
          name={itemName("reviewerId")}
          rules={[{ required: true, message: "请选择审核人" }]}
        >
          <Select allowClear showSearch optionFilterProp="label" placeholder="请选择审核人" options={reviewerOptions} />
        </Form.Item>
      </Col>
      <Col xs={24} md={submissionEnabled ? 12 : 8}>
        <Form.Item label="执行人" name={itemName("assigneeId")}>
          <Select allowClear showSearch optionFilterProp="label" placeholder="请选择执行人" options={assigneeOptions} />
        </Form.Item>
      </Col>
      <Col xs={24} md={8} hidden={!submissionEnabled}>
        <Form.Item label="初稿时间" name={itemName("firstDraftAt")}>
          <DatePicker style={{ width: "100%" }} placeholder="请选择初稿日期" />
        </Form.Item>
      </Col>
      <Col xs={24} md={8} hidden={!submissionEnabled}>
        <Form.Item label="修改时间" name={itemName("revisionAt")}>
          <DatePicker style={{ width: "100%" }} placeholder="请选择修改日期" />
        </Form.Item>
      </Col>
      <Col xs={24} md={8}>
        <Form.Item label={submissionEnabled ? "定稿时间" : "截止时间"} name={itemName("finalAt")} rules={[{ required: true, message: submissionEnabled ? "请选择定稿时间" : "请选择截止时间" }]}>
          <DatePicker style={{ width: "100%" }} placeholder={submissionEnabled ? "请选择定稿日期" : "请选择截止日期"} />
        </Form.Item>
      </Col>
    </Row>
  );
};

const BriefForm = ({
  project,
  client,
  creator,
  initialBrief,
  employees = [],
  onSubmit,
}: Props) => {
  const [form] = Form.useForm<FormValues>();
  const [step, setStep] = useState(0);
  const [activeKeys, setActiveKeys] = useState<string[]>([]);
  const [readingImages, setReadingImages] = useState(false);
  const imageReaders = useRef(0);
  const trackImageReading = (reading: boolean) => {
    imageReaders.current = Math.max(0, imageReaders.current + (reading ? 1 : -1));
    setReadingImages(imageReaders.current > 0);
  };
  const nextWorkItemKey = useRef(0);
  const { submitting, runWithSubmitLock } = useSubmitLock();
  const employeeOptions = employees.map(({ id, name }) => ({ label: name, value: id }));
  const defaultDesignReviewerId = getDefaultWorkItemReviewerId(
    employees,
    "DESIGN",
  );
  const watchedWorkItems = Form.useWatch("workItems", form);
  const knownWorkItemKeys = useRef<Set<string>>(new Set());
  const initialValues: FormValues = {
    title: initialBrief?.title ?? "",
    description: initialBrief?.description ?? "",
    images: (initialBrief?.images ?? []).map((image) => ({ url: image.url, name: image.name ?? "" })),
    projectId: project.id,
    clientId: client.id,
    creatorId: initialBrief?.creator?.id ?? creator.id,
    ownerId: initialBrief?.owner?.id ?? creator.id,
    workItems: (initialBrief?.workItems ?? []).map((item) => ({
      id: item.id,
      uiKey: item.id,
      submissionEnabled: item.submissionEnabled ?? getDefaultSubmissionEnabled(item.type),
      sourceFilePolicy: item.sourceFilePolicy ?? (item.type === "DESIGN" ? "REQUIRED" : "OPTIONAL"),
      type: (["DESIGN", "COPY", "PROJECT_MANAGEMENT", "NEW_MEDIA"] as const).includes(item.type as WorkItemType)
        ? item.type as WorkItemType
        : "DESIGN",
      title: item.title,
      description: item.description,
      images: (item.images ?? []).map((image) => ({ url: image.url, name: image.name ?? "" })),
      reviewerId: item.reviewer?.id,
      assigneeId: item.assignee?.id,
      firstDraftAt: item.firstDraftAt ? dayjs(item.firstDraftAt) : undefined,
      revisionAt: item.revisionAt ? dayjs(item.revisionAt) : undefined,
      finalAt: dayjs(item.finalAt),
    })),
  };

  useEffect(() => {
    const currentKeys = (watchedWorkItems ?? [])
      .map((item) => item?.uiKey)
      .filter((key): key is string => Boolean(key));
    const addedKeys = currentKeys.filter(
      (key) => !knownWorkItemKeys.current.has(key),
    );

    if (addedKeys.length > 0) {
      setActiveKeys(addedKeys);
    }
    knownWorkItemKeys.current = new Set(currentKeys);
  }, [watchedWorkItems]);

  const goToWorkItems = async () => {
    await form.validateFields(["title", "description", "projectId", "clientId", "creatorId", "ownerId"]);
    setStep(1);
  };

  return (
    <ConfigProvider locale={zhCN}>
      <Form<FormValues>
        form={form}
        layout="vertical"
        initialValues={initialValues}
        onFinish={() => runWithSubmitLock(async () => {
          // Collapsed work items may have no mounted fields, so onFinish's values can omit them.
          const values = form.getFieldsValue(true) as FormValues;
          const workItems = (values.workItems ?? []).filter(
            (item): item is WorkItemFormValue => Boolean(item),
          );
          if (workItems.length === 0) {
            message.error("请至少添加一个需求工作项");
            return;
          }
          if (readingImages) { message.warning("请等待图片读取完成"); return; }
          let images: BriefFormPayload["images"];
          try {
            images = await resolveImageDrafts(values.images ?? []);
            await Promise.all(workItems.map(async (item) => {
              item.images = await resolveImageDrafts(item.images ?? []);
            }));
          } catch (error) {
            message.error(error instanceof Error ? error.message : "图片上传失败，请重试");
            setStep(0);
            return;
          }
          try {
            await onSubmit({
              title: values.title.trim(), description: values.description?.trim() ?? "", images, projectId: values.projectId,
              ownerId: values.ownerId, creatorId: values.creatorId,
              workItems: workItems.map(({ uiKey: _uiKey, ...item }) => {
                void _uiKey;
                return {
                  ...item, title: item.title.trim(), description: item.description?.trim() ?? "", images: item.images ?? [],
                  firstDraftAt: item.firstDraftAt?.format("YYYY-MM-DD"),
                  revisionAt: item.revisionAt?.format("YYYY-MM-DD"),
                  finalAt: item.finalAt?.format("YYYY-MM-DD"),
                  creatorId: values.creatorId,
                };
              }),
            });
          } catch (error) {
            message.error(error instanceof Error ? error.message : "保存需求单失败，请重试");
          }
        })}
      >
        <Steps current={step} responsive={false} style={{ maxWidth: 760, margin: "8px auto 28px" }} items={[{ title: "需求信息" }, { title: "需求工作项" }]} />

        <div style={{ display: step === 0 ? "block" : "none" }}>
          <Form.Item label="需求标题" name="title" rules={[{ required: true, whitespace: true, message: "请输入需求标题" }]}>
            <Input placeholder="请输入需求标题" />
          </Form.Item>
          <Form.Item label="需求描述（可选）" name="description">
            <Input.TextArea placeholder="输入文字需求，也可以只上传图片" rows={3} style={{ resize: "none" }} />
          </Form.Item>
          <Form.Item label="需求图片（可选）" name="images">
            <ImageAttachmentPicker onReadingChange={trackImageReading} disabled={submitting} hint="可上传整理好的视觉需求图；支持选择或粘贴图片，每组最多 20 张。" />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}><Form.Item label="所属项目" name="projectId" rules={[{ required: true }]}><Select disabled options={[{ label: project.name, value: project.id }]} /></Form.Item></Col>
            <Col span={12}><Form.Item label="所属客户" name="clientId" rules={[{ required: true }]}><Select disabled options={[{ label: client.name, value: client.id }]} /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}><Form.Item label="发起人" name="creatorId" rules={[{ required: true }]}><Select disabled options={[{ label: creator.name, value: creator.id }]} /></Form.Item></Col>
            <Col span={12}><Form.Item label="负责人" name="ownerId" rules={[{ required: true, message: "请选择负责人" }]}><Select showSearch optionFilterProp="label" placeholder="请选择负责人" options={employeeOptions} /></Form.Item></Col>
          </Row>
          <Flex className="brief-form-footer-actions" justify="flex-end"><Button type="primary" onClick={goToWorkItems}>下一步</Button></Flex>
        </div>

        <div style={{ display: step === 1 ? "block" : "none" }}>
          <Form.List name="workItems" rules={[{ validator: async (_, value) => { if (!value?.length) throw new Error("请至少添加一个需求工作项"); } }]}>
            {(fields, { add, remove }, { errors }) => {
              const addWorkItem = () => {
                nextWorkItemKey.current += 1;
                const uiKey = `work-item-${nextWorkItemKey.current}`;
                const pendingFieldKey = String(fields.length);
                add({
                  type: "DESIGN",
                  submissionEnabled: true,
                  sourceFilePolicy: "REQUIRED",
                  title: "",
                  description: "",
                  uiKey,
                  reviewerId: defaultDesignReviewerId,
                });
                setActiveKeys([uiKey, pendingFieldKey]);
              };
              return (
                <>
                  <Flex justify="space-between" align="center" wrap gap={12} style={{ marginBottom: 12 }}>
                    <Typography.Title level={4} style={{ margin: 0 }}>需求工作项（{fields.length}）</Typography.Title>
                    {fields.length === 0 ? (
                      <Button icon={<PlusOutlined />} onClick={addWorkItem}>
                        添加工作项
                      </Button>
                    ) : null}
                  </Flex>
                  {fields.length === 0 ? (
                    <div style={{ border: "1px dashed #d9d9d9", borderRadius: 8, padding: "24px 12px" }}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="请添加设计或文案工作项" /></div>
                  ) : (
                    <>
                      <Collapse
                        className="brief-work-items-collapse"
                        activeKey={activeKeys}
                        onChange={(keys) => setActiveKeys(Array.isArray(keys) ? keys.map(String) : [String(keys)])}
                        style={{ background: "#fff" }}
                        items={fields.map((field) => {
                          const item = watchedWorkItems?.[field.name] as WorkItemFormValue | undefined;
                          const type = item?.type ?? "DESIGN";
                          const meta = typeMeta[type];
                          const assigneeName = employeeOptions.find((option) => option.value === item?.assigneeId)?.label;
                          return {
                            key: item?.uiKey ?? String(field.name),
                            label: <Space size={12} align="center" wrap><Typography.Text strong>{item?.title?.trim() || `未命名${meta.label}工作项`}</Typography.Text><Tag color={meta.color}>{meta.label}</Tag><Typography.Text type="secondary">执行人：{assigneeName || "待指派执行人"}</Typography.Text></Space>,
                            extra: <Button type="text" danger aria-label="删除工作项" icon={<DeleteOutlined />} onClick={(event) => { event.stopPropagation(); remove(field.name); }} />,
                      children: <WorkItemFormFields fieldName={field.name} employees={employees} projectOwnerId={project.ownerId} disabled={submitting} onReadingChange={trackImageReading} />,
                          };
                        })}
                      />
                      <Flex justify="flex-end" style={{ marginTop: 12 }}>
                        <Button icon={<PlusOutlined />} onClick={addWorkItem}>
                          添加工作项
                        </Button>
                      </Flex>
                    </>
                  )}
                  <Form.ErrorList errors={errors} />
                </>
              );
            }}
          </Form.List>
          <Flex className="brief-form-footer-actions" justify="space-between">
            <Button onClick={() => setStep(0)}>上一步</Button>
            <Button type="primary" htmlType="submit" loading={submitting} disabled={submitting}>
              {initialBrief ? "保存" : "创建"}
            </Button>
          </Flex>
        </div>
      </Form>
    </ConfigProvider>
  );
};

export default BriefForm;
