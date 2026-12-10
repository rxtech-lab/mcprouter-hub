"use client";

import { SelectField, TextField } from "@/components/m3/text-field";
import type { ApiToolField } from "@/lib/api-tool-apps";
import { useT } from "@/lib/i18n/client";
import type { ToolInput } from "@/lib/mcp/types";

export function toolFormInput(form: HTMLFormElement, fields: ApiToolField[]) {
  const data = new FormData(form);
  const input: ToolInput = {};
  for (const { name, type } of fields) {
    const value = data.get(name)?.toString().trim();
    if (!value) continue;
    input[name] = type === "string" ? value : type === "boolean" ? value === "true" : Number(value);
  }
  return input;
}

function InputField({ field, value }: { field: ApiToolField; value: unknown }) {
  const t = useT();
  const { name, description, required, minimum, maximum, type } = field;
  const props = { name, label: name, supporting: description, required, defaultValue: String(value ?? field.default ?? "") };
  if (field.enum || type === "boolean") {
    return (
      <SelectField {...props}>
        {!required || props.defaultValue === "" ? <option value="" disabled={required}>{required ? t("Select a value") : t("Default")}</option> : null}
        {field.enum?.map((item) => <option key={item} value={item}>{item}</option>)}
        {type === "boolean" ? <><option value="true">{t("Yes")}</option><option value="false">{t("No")}</option></> : null}
      </SelectField>
    );
  }
  return <TextField {...props} type={type === "string" ? "text" : "number"} min={minimum} max={maximum} step={type === "integer" ? 1 : "any"} />;
}

export function ToolFields({ fields, values }: { fields: ApiToolField[]; values?: ToolInput }) {
  return fields.map((field) => <InputField key={field.name} field={field} value={values?.[field.name]} />);
}
