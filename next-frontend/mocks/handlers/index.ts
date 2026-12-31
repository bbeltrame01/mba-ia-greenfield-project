import { handlers as authHandlers } from "./auth";
import { handlers as catalogHandlers } from "./catalog";
import { handlers as socialHandlers } from "./social";
import { handlers as seedHandlers } from "./_seed";

export const handlers = [
  ...authHandlers,
  ...catalogHandlers,
  ...socialHandlers,
  ...seedHandlers,
];
