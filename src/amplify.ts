import { Amplify } from "aws-amplify";

const generatedOutputs = import.meta.glob("../amplify_outputs.json", {
  eager: true,
  import: "default",
});
const outputs = generatedOutputs["../amplify_outputs.json"];

export const amplifyConfigured = Boolean(outputs);

if (outputs) {
  Amplify.configure(outputs as Parameters<typeof Amplify.configure>[0]);
}
