/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";

const A4_CONTENT_WIDTH_MM = 190;
const A4_CONTENT_HEIGHT_MM = 277;
const CSS_PX_PER_MM = 96 / 25.4;
const A4_CONTENT_WIDTH_PX = A4_CONTENT_WIDTH_MM * CSS_PX_PER_MM;

export function A4PageFrame({ children }: { children: React.ReactNode }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [pageHeight, setPageHeight] = useState(A4_CONTENT_HEIGHT_MM * CSS_PX_PER_MM);

  useEffect(() => {
    const viewport = viewportRef.current;
    const page = pageRef.current;
    if (!viewport || !page) return;

    const viewportObserver = new ResizeObserver(([entry]) => {
      setViewportWidth(entry.contentRect.width);
    });
    const pageObserver = new ResizeObserver(([entry]) => {
      setPageHeight(Math.max(A4_CONTENT_HEIGHT_MM * CSS_PX_PER_MM, entry.contentRect.height));
    });

    viewportObserver.observe(viewport);
    pageObserver.observe(page);

    return () => {
      viewportObserver.disconnect();
      pageObserver.disconnect();
    };
  }, []);

  const scale = viewportWidth > 0 ? Math.min(1, viewportWidth / A4_CONTENT_WIDTH_PX) : 1;

  return (
    <div ref={viewportRef} className="w-full overflow-hidden">
      <div
        className="mx-auto"
        style={{
          width: `${A4_CONTENT_WIDTH_PX * scale}px`,
          height: `${pageHeight * scale}px`,
        }}
      >
        <div ref={pageRef} className="w-[190mm]" style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
