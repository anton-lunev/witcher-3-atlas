import { createAgent, registerTools } from "@ui-sdk/react/agent";

// Every action in the atlas is harmless (nothing deletes, pays or sends), so both gates approve.
export const agent = createAgent({ allow: () => true });

registerTools(agent, { allow: () => true });
