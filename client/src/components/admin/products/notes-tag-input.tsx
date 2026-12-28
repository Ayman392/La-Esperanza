"use client";

import { Plus, X } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface NotesTagInputProps {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

const MAX_NOTES = 20;

export default function NotesTagInput({
  label,
  placeholder,
  values,
  onChange,
  disabled = false,
}: NotesTagInputProps) {
  const inputId = useId();
  const [draft, setDraft] = useState("");

  const addNotesFromText = (raw: string) => {
    const pieces = raw
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (pieces.length === 0) return;

    const existingLower = new Set(values.map((v) => v.toLowerCase()));
    const next = [...values];
    for (const piece of pieces) {
      if (next.length >= MAX_NOTES) break;
      const clipped = piece.slice(0, 60);
      const key = clipped.toLowerCase();
      if (!existingLower.has(key)) {
        existingLower.add(key);
        next.push(clipped);
      }
    }
    onChange(next);
    setDraft("");
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addNotesFromText(draft);
    } else if (event.key === "Backspace" && draft.length === 0 && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  const removeAt = (index: number) => {
    onChange(values.filter((_, idx) => idx !== index));
  };

  return (
    <div className="gd-field">
      <Label htmlFor={inputId}>{label}</Label>
      <div className="gd-tag-input-row">
        <Input
          className="gd-input"
          disabled={disabled || values.length >= MAX_NOTES}
          id={inputId}
          onBlur={() => {
            if (draft.trim().length > 0) {
              addNotesFromText(draft);
            }
          }}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            if (pasted.includes(",")) {
              event.preventDefault();
              addNotesFromText(pasted);
            }
          }}
          placeholder={placeholder}
          type="text"
          value={draft}
        />
        <Button
          aria-label={`Add ${label.toLowerCase()}`}
          className="gd-secondary shrink-0"
          disabled={
            disabled || draft.trim().length === 0 || values.length >= MAX_NOTES
          }
          onClick={() => addNotesFromText(draft)}
          size="sm"
          type="button"
          variant="outline"
        >
          <Plus aria-hidden="true" className="size-3.5" />
          Add
        </Button>
      </div>
      {values.length > 0 ? (
        <div className="gd-tag-list">
          {values.map((tag, index) => (
            <span className="gd-tag-chip" key={tag}>
              {tag}
              <button
                aria-label={`Remove ${tag}`}
                disabled={disabled}
                onClick={() => removeAt(index)}
                type="button"
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <span className="gd-field-hint">
          Press Enter or comma after each note.
        </span>
      )}
    </div>
  );
}
