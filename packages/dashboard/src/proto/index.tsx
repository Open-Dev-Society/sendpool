// Three candidate designs for the Overview, opened with ?v=wallet, ?v=station or
// ?v=night. Temporary: the picked one becomes the dashboard and this folder goes.
import { type ComponentType, lazy } from "react";
import type { Shell } from "../App.tsx";
import { savedKey } from "../api.ts";

const PROTOTYPES: Record<string, ComponentType<Shell>> = {
  wallet: lazy(() => import("./wallet/index.tsx")),
  station: lazy(() => import("./station/index.tsx")),
  night: lazy(() => import("./night/index.tsx")),
};

const asked = new URLSearchParams(location.search).get("v") ?? "";

/** Null until someone has signed in, so the normal sign-in screen shows first. */
export const Prototype = savedKey() ? (PROTOTYPES[asked] ?? null) : null;
export const prototypeAsked = asked in PROTOTYPES;
