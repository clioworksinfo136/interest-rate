import { type ClientSchema, a, defineData } from "@aws-amplify/backend";
import { fetchRates } from "../functions/fetch-rates/resource";

const schema = a.schema({
  getInterestRates: a
    .query()
    .returns(a.json())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(fetchRates)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: "apiKey",
    apiKeyAuthorizationMode: {
      expiresInDays: 30,
    },
  },
});
