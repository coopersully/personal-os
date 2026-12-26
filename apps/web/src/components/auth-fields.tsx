import { type ComponentProps, useId } from "react";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type TextFieldProps = Omit<ComponentProps<"input">, "type"> & {
  error?: string | undefined;
  label: string;
  type?: "email" | "tel" | "text";
};

export function TextField({
  error,
  id,
  label,
  className = "h-11",
  type = "text",
  ...props
}: TextFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
      <Input
        {...props}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        autoCapitalize="none"
        autoCorrect="off"
        className={className}
        id={fieldId}
        type={type}
      />
      {error ? <FieldError id={`${fieldId}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

type EmailFieldProps = Omit<TextFieldProps, "label" | "type"> & {
  label?: string;
};

export function EmailField({
  label = "Email",
  placeholder = "sam@example.com",
  ...props
}: EmailFieldProps) {
  return (
    <TextField
      {...props}
      autoCapitalize="none"
      autoCorrect="off"
      inputMode="email"
      label={label}
      placeholder={placeholder}
      spellCheck={false}
      type="email"
    />
  );
}
