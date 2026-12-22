import type { Shell } from "../../App.tsx";
import "./wallet.css";

export default function Prototype({ overview }: Shell) {
  return <main>{overview.providers.length} services</main>;
}
