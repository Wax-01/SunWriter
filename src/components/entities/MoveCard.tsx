"use client";

import { useState, type FormEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { Group } from "@/lib/entities/client";
import { groupName } from "@/lib/entities/groups";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { SelectField } from "../SelectField";

type Props = {
  groups: readonly Group[];
  groupId: string;
  typeId: string | null;
  busy: boolean;
  disabled: boolean;
  message: { kind: "error" | "success" | "info"; text: string } | null;
  onMove: (groupId: string, typeId: string | null) => void;
  dict: Dictionary["entities"];
};

/** Grupo y tipo de una ficha. */
export function MoveCard({ groups, groupId, typeId, busy, disabled, message, onMove, dict }: Props) {
  const [group, setGroup] = useState(groupId);
  const [type, setType] = useState(typeId ?? "");
  const saved = `${groupId}:${typeId}`;
  const [seen, setSeen] = useState(saved);
  // Lo guardado cambió: los desplegables vuelven a partir de ello.
  if (seen !== saved) {
    setSeen(saved);
    setGroup(groupId);
    setType(typeId ?? "");
  }
  const types = groups.find((g) => g.id === group)?.types ?? [];
  const changed = group !== groupId || type !== (typeId ?? "");

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (changed && !busy && !disabled) onMove(group, type || null);
  }

  return (
    <form onSubmit={onSubmit} aria-label={dict.moveTitle} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{dict.moveTitle}</h2>
      <SelectField
        label={dict.groupLabel}
        value={group}
        disabled={busy || disabled}
        onChange={(event) => {
          setGroup(event.target.value);
          setType(event.target.value === groupId ? (typeId ?? "") : "");
        }}
      >
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {groupName(g, dict)}
          </option>
        ))}
      </SelectField>
      <SelectField label={dict.typeLabel} value={type} disabled={busy || disabled} onChange={(event) => setType(event.target.value)}>
        <option value="">{dict.noType}</option>
        {types.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </SelectField>
      <Button variant="secondary" type="submit" loading={busy} loadingLabel={dict.moving} disabled={disabled} className="self-start">
        {dict.moveAction}
      </Button>
      <FormMessage kind={message?.kind}>{message && <p>{message.text}</p>}</FormMessage>
    </form>
  );
}
