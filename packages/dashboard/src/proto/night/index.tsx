import type { Shell } from "../../App.tsx";
import "./night.css";

export default function Prototype({ overview }: Shell) {
  return <main>{overview.providers.length} services</main>;
}
