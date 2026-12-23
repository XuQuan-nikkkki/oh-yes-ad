"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Typography } from "antd";

export default function BriefDescription({ description, showTitle = true, title = "需求描述" }: { description: string; showTitle?: boolean; title?: string }) {
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const contentRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (expanded) return;
    const content = contentRef.current;
    if (!content) return;
    const measure = () => setCanExpand(content.scrollHeight > content.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [description, expanded]);

  return (
    <div className={`brief-description${showTitle ? "" : " brief-description-no-title"}`}>
      {showTitle ? <div className="brief-description-heading">
        <Typography.Text strong style={{ fontSize: 16 }}>{title}</Typography.Text>
      </div> : null}
      <p ref={contentRef} className={`brief-description-content${expanded ? "" : " brief-description-preview"}`}>{description}</p>
      {canExpand ? <Button type="link" size="small" className="brief-expand-action"
        onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
        {expanded ? "收起" : "展开全文"}
      </Button> : null}
    </div>
  );
}
