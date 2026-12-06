import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-transparent bg-input-surface text-foreground px-2.5 py-2 text-base transition-colors outline-none placeholder:text-input-placeholder hover:bg-input-surface-hover hover:placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-input-surface focus-visible:placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm dark:aria-invalid:border-destructive/50",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
