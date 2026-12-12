import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { buttonVariants } from "../components/ui/button.tsx";
import { ExpanderArrow } from "./ExpanderArrow.tsx";

const ROW =
  "flex w-full items-center gap-2 py-0.5 text-start transition-colors ease-out hover:bg-w3-row-hover";

const triggerVariants = cva("", {
  variants: {
    variant: {
      action: buttonVariants({ variant: "action" }),
      toolbar: buttonVariants({ variant: "toolbar" }),
      row: `${ROW} w3-sel-map min-h-10 cursor-pointer pe-1 pointer-coarse:min-h-11`,
      card: `${ROW} px-1`,
    },
  },
  defaultVariants: { variant: "action" },
});

export function Disclosure(props: ComponentProps<typeof Collapsible>): ReactNode {
  return <Collapsible {...props} />;
}

export function DisclosureTrigger({
  variant,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof CollapsibleTrigger>, "className" | "children"> &
  VariantProps<typeof triggerVariants> & {
    readonly className?: string;
    readonly children?: ReactNode;
  }): ReactNode {
  return (
    <CollapsibleTrigger className={cn(triggerVariants({ variant }), className)} {...props}>
      {children}
      <ExpanderArrow />
    </CollapsibleTrigger>
  );
}

export function DisclosurePanel(props: ComponentProps<typeof CollapsiblePanel>): ReactNode {
  return <CollapsiblePanel {...props} />;
}
