"use client";

import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react";
import { useEffect, useRef, useState } from "react";

/**
 * Smooth-step edge that reveals a small red delete button in its center when
 * hovered. Branch labels (Rule 1, Success, …) stay visible until hovered.
 */
export function FlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  label,
  labelStyle,
}: EdgeProps) {
  const { deleteElements } = useReactFlow();
  const [hovered, setHovered] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  function clearLeaveTimer() {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }

  function enter() {
    clearLeaveTimer();
    setHovered(true);
  }

  function leave() {
    clearLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      setHovered(false);
    }, 140);
  }

  useEffect(() => clearLeaveTimer, []);

  return (
    <>
      <g onMouseEnter={enter} onMouseLeave={leave}>
        <BaseEdge
          id={id}
          path={edgePath}
          style={style}
          markerEnd={markerEnd}
          interactionWidth={24}
        />
      </g>
      {label || hovered ? (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: hovered ? "all" : "none",
            }}
            className="nodrag nopan"
            onMouseEnter={enter}
            onMouseLeave={leave}
          >
            {hovered ? (
              <button
                type="button"
                title="Delete link"
                aria-label="Delete link"
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  clearLeaveTimer();
                  setHovered(false);
                  void deleteElements({ edges: [{ id }] });
                }}
                className="flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white shadow-md ring-2 ring-white transition hover:bg-red-700"
              >
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M5 7h14M9.5 7V5h5v2M7 7l.8 12h8.4L17 7"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            ) : (
              <span
                style={labelStyle}
                className="rounded bg-white px-1.5 py-0.5 text-[10px] leading-3 text-zinc-500 shadow-sm"
              >
                {label}
              </span>
            )}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
