"use client";

import { useState } from "react";
import { Button, Image, Typography } from "antd";

export type GalleryImage = { id?: string; url: string; name?: string | null };

type Props = {
  images?: GalleryImage[];
  title: string;
  variant?: "regular" | "compact" | "thumbnails";
  showTitle?: boolean;
  showEmpty?: boolean;
};

export default function ImageAttachmentGallery({ images, title, variant = "regular", showTitle = true, showEmpty = false }: Props) {
  const [expanded, setExpanded] = useState(false);
  const imageList = images ?? [];
  if (!imageList.length && !showEmpty) return null;
  const visibleImages = expanded || variant === "thumbnails" ? imageList : imageList.slice(0, 2);
  return (
    <section className={`image-attachment-gallery image-attachment-gallery-${variant}`} aria-label={title}>
      {showTitle ? <div className="image-attachment-gallery-heading">
        <Typography.Text strong>{title}{imageList.length ? `（${imageList.length}张）` : ""}</Typography.Text>
      </div> : null}
      {imageList.length ? <Image.PreviewGroup items={imageList.map((image) => image.url)}>
        <div className="image-attachment-gallery-list">
          {visibleImages.map((image, index) => (
            <Image key={image.id ?? `${image.url}-${index}`} src={image.url} alt={image.name || `${title} ${index + 1}`} />
          ))}
        </div>
      </Image.PreviewGroup> : null}
      {variant !== "thumbnails" && imageList.length > 2 ? <Button type="link" size="small" className="image-attachment-gallery-expand-action"
        onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
        {expanded ? "收起图片" : `查看全部 ${imageList.length} 张`}
      </Button> : null}
    </section>
  );
}
