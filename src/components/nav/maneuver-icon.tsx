import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  RotateCcw,
  type LucideProps,
} from "lucide-react";
import type { Maneuver } from "@/lib/gpx";

export function ManeuverIcon({ maneuver, ...props }: { maneuver: Maneuver | "straight" } & LucideProps) {
  switch (maneuver) {
    case "slight-left": return <ArrowUpLeft {...props} />;
    case "slight-right": return <ArrowUpRight {...props} />;
    case "left": return <CornerUpLeft {...props} />;
    case "right": return <CornerUpRight {...props} />;
    case "sharp-left": return <CornerUpLeft {...props} style={{ ...props.style, transform: "rotate(-35deg)" }} />;
    case "sharp-right": return <CornerUpRight {...props} style={{ ...props.style, transform: "rotate(35deg)" }} />;
    case "uturn": return <RotateCcw {...props} />;
    case "arrive": return <Flag {...props} />;
    default: return <ArrowUp {...props} />;
  }
}
