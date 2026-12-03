import {
  Check,
  CircleAlert,
  Minus,
  OctagonAlert,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import { categories } from "./archive";

const icons = [
  Check,
  Minus,
  TriangleAlert,
  CircleAlert,
  ShieldAlert,
  OctagonAlert,
];

export function Category({
  index,
  className = "",
}: {
  index: number;
  className?: string;
}) {
  const Icon = icons[index];
  return (
    <span className={`category category${index} ${className}`.trim()}>
      <Icon aria-hidden />
      {categories[index][0]}
    </span>
  );
}
