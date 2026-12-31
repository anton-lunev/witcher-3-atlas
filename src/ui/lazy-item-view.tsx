import type { ComponentProps, ReactNode } from "react";
import { ItemSourcesPanel } from "../items/ItemSourcesPanel.tsx";
import { useItemCatalog } from "../items/useItemCatalog.ts";

export function ItemSourcesView({
  needCatalog,
  ...props
}: Omit<ComponentProps<typeof ItemSourcesPanel>, "catalog"> & {
  readonly needCatalog: boolean;
}): ReactNode {
  const catalog = useItemCatalog(needCatalog);
  return <ItemSourcesPanel {...props} catalog={catalog} />;
}
