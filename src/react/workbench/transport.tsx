"use client";

import type { ReactNode } from "react";

import { Button, cn } from "@moritzbrantner/ui";

import { formatTimelineEditorTimeMs } from "../../core";
import type { TimelineEditorTimeMode, TimelineEditorTimeRange } from "../../core";
import type { TimelineWorkbenchTransportState } from "./types";

type TimelineWorkbenchTransportProps = {
  currentTimeMs: number;
  durationMs: number;
  frameStepMs: number;
  timeMode: TimelineEditorTimeMode;
  loopRange?: TimelineEditorTimeRange;
  /** Controls at the end of the strip. */
  children?: ReactNode;
  readOnly: boolean;
  transportState: TimelineWorkbenchTransportState;
  onJumpEnd: () => void;
  onJumpStart: () => void;
  onNextFrame: () => void;
  onPreviousFrame: () => void;
  onShuttleBackward: () => void;
  onShuttleForward: () => void;
  onToggleLoop: () => void;
  onTogglePlay: () => void;
};

export function TimelineWorkbenchTransport({
  currentTimeMs,
  durationMs,
  frameStepMs,
  timeMode,
  loopRange,
  children,
  readOnly,
  transportState,
  onJumpEnd,
  onJumpStart,
  onNextFrame,
  onPreviousFrame,
  onShuttleBackward,
  onShuttleForward,
  onToggleLoop,
  onTogglePlay,
}: TimelineWorkbenchTransportProps) {
  const disabled = readOnly || durationMs <= 0;
  const isPlaying = transportState.status === "playing";
  const rateLabel = `${transportState.playbackRate}x`;
  const stepLabel = timeMode === "frames" ? "frame" : "step";
  const loopLabel = loopRange
    ? `${formatTimelineEditorTimeMs(loopRange.startMs)} - ${formatTimelineEditorTimeMs(loopRange.endMs)}`
    : "Document";

  return (
    <div
      data-slot="timeline-workbench-transport"
      className="flex min-h-10 min-w-0 items-center gap-2 border-b [[data-narrow=true]_&]:flex-wrap [[data-narrow=true]_&]:gap-y-0 [[data-narrow=true]_&]:px-1 border-border/60 bg-muted/30 px-3 py-1.5"
    >
      <div className="flex shrink-0 items-center gap-1">
        <TransportButton label="Jump to start" disabled={disabled} onClick={onJumpStart}>
          <TransportIcon path="M3 3h2v10H3zM13 3v10L6 8z" />
        </TransportButton>
        <TransportButton
          label={`Step back one ${stepLabel}`}
          disabled={disabled || frameStepMs <= 0}
          onClick={onPreviousFrame}
        >
          <TransportIcon path="M11 3v10L4 8z" />
        </TransportButton>
        <TransportButton
          label="Shuttle backward"
          hint="Play backward; press again to go faster"
          disabled={disabled}
          onClick={onShuttleBackward}
        >
          <TransportIcon path="M8 3v10L1.5 8zM14.5 3v10L8 8z" />
        </TransportButton>
        <TransportButton
          label={isPlaying ? "Pause" : "Play"}
          disabled={disabled}
          emphasized
          onClick={onTogglePlay}
        >
          {isPlaying ? "Pause" : "Play"}
        </TransportButton>
        <TransportButton
          label="Shuttle forward"
          hint="Play forward; press again to go faster"
          disabled={disabled}
          onClick={onShuttleForward}
        >
          <TransportIcon path="M8 3v10l6.5-5zM1.5 3v10L8 8z" />
        </TransportButton>
        <TransportButton
          label={`Step ahead one ${stepLabel}`}
          disabled={disabled || frameStepMs <= 0}
          onClick={onNextFrame}
        >
          <TransportIcon path="M5 3v10l7-5z" />
        </TransportButton>
        <TransportButton label="Jump to end" disabled={disabled} onClick={onJumpEnd}>
          <TransportIcon path="M11 3h2v10h-2zM3 3v10l7-5z" />
        </TransportButton>
        <TransportButton
          label="Loop"
          disabled={disabled}
          pressed={transportState.loop}
          onClick={onToggleLoop}
        >
          Loop
        </TransportButton>
      </div>
      <div className="min-w-0 flex-1 truncate text-xs tabular-nums text-muted-foreground">
        {formatTimelineEditorTimeMs(currentTimeMs)} / {formatTimelineEditorTimeMs(durationMs)}
        {transportState.loop ? (
          <span className="ml-2 hidden sm:inline">Loop: {loopLabel}</span>
        ) : null}
      </div>
      <div
        data-slot="timeline-workbench-transport-rate"
        className={cn(
          "shrink-0 rounded border border-border/70 bg-background px-2 py-0.5 text-xs tabular-nums",
          isPlaying ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {rateLabel}
      </div>
      {children}
    </div>
  );
}

function TransportButton({
  children,
  disabled,
  emphasized = false,
  hint,
  label,
  pressed,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  emphasized?: boolean;
  hint?: string;
  label: string;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={emphasized || pressed ? "default" : "ghost"}
      aria-label={label}
      title={hint ?? label}
      aria-pressed={pressed}
      disabled={disabled}
      className="h-7 min-w-7 px-2 text-xs pointer-coarse:h-10 pointer-coarse:min-w-10"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function TransportIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" className="size-3.5 fill-current">
      <path d={path} />
    </svg>
  );
}
