"use client";

import Image, { type ImageProps } from "next/image";
import { useState, type ReactNode } from "react";

/** A story's photo. If it can't be loaded, `fallback` takes its place, not a broken picture. */
export function StoryPhoto({ fallback, ...props }: Omit<ImageProps, "alt"> & { fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return (
    <Image
      {...props}
      alt=""
      onError={() => setFailed(true)}
      // It may have failed before the page's script was ready to hear about it.
      ref={(img) => {
        if (img?.complete && !img.naturalWidth) setFailed(true);
      }}
    />
  );
}
