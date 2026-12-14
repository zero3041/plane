/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export function ApprovalDecisionRow({ label, checked }: { label: string; checked: boolean }) {
  return (
    <p className="flex items-center justify-between gap-2 pl-2">
      <span>− {label}:</span>
      <span className="mr-1 inline-flex size-[5mm] shrink-0 items-center justify-center border border-black text-[10pt] leading-none">
        {checked ? "✓" : ""}
      </span>
    </p>
  );
}

export function ApprovalWriteInLine({ label, rows = 1 }: { label: string; rows?: 1 | 2 }) {
  return (
    <div className="space-y-0.5 pl-2">
      <p>− {label}:</p>
      <div className="space-y-0.5 pr-1">
        <span className="block h-[4mm] overflow-hidden leading-[4mm] whitespace-nowrap">
          ................................................................................................................
        </span>
        {rows === 2 && (
          <span className="block h-[4mm] overflow-hidden leading-[4mm] whitespace-nowrap">
            ................................................................................................................
          </span>
        )}
      </div>
    </div>
  );
}
