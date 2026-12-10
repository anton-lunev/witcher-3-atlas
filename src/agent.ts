import { createAgent, registerTools } from "@ui-sdk/react/agent";

// The person confirms clearing progress with the dialog's button.
export const agent = createAgent({ allow: (step) => !step.confirm });

registerTools(agent, { allow: (step) => !step.confirm });
