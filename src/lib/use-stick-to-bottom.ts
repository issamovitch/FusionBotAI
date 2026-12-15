"use client";

import { useEffect, type RefObject } from "react";

/**
 * Keeps a chat scroll container pinned to the very bottom.
 *
 * It scrolls immediately when mounted and on every DOM/content-size change,
 * including late layout shifts from images, videos, cards and other rich
 * flow elements. The content wrapper lets a ResizeObserver notice height
 * changes anywhere inside the thread.
 */
export function useStickToBottom(
  listRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    const list = listRef.current;
    const content = contentRef.current;
    if (!list || !content) return;

    let frame = 0;

    const scrollToBottom = () => {
      const apply = () => {
        list.scrollTop = list.scrollHeight;
      };
      apply();
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(apply);
    };

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(scrollToBottom);
    resizeObserver?.observe(list);
    resizeObserver?.observe(content);

    const mutationObserver = new MutationObserver(scrollToBottom);
    mutationObserver.observe(content, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    scrollToBottom();

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
    };
  }, [listRef, contentRef]);
}
