import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Prototype } from "./proto/index.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
// A prototype brings its own styles and shares none with the current design.
if (!Prototype) await import("./styles.css");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
