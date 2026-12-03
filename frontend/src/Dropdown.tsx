import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { useRef, type ReactNode } from "react";

type Option<T> = {
  value: T;
  label: string;
  detail?: string;
  disabled?: boolean;
};

export default function Dropdown<T extends string | number>({
  label, value, options, onChange, icon, className = "",
}: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  icon?: ReactNode;
  className?: string;
}) {
  // A modal dialog makes everything outside it inert, including body portals.
  const container = useRef<HTMLElement | null>(null);
  const selected = options.find((item) => item.value === value);
  return (
    <Select.Root<T>
      items={options}
      value={value}
      onValueChange={(next) => { if (next !== null) onChange(next); }}
      modal={false}
    >
      <Select.Trigger
        ref={(node) => { container.current = node?.closest("dialog") ?? document.body; }}
        aria-label={label}
        className={`dropdown ${className}`}
      >
        {icon}
        <Select.Value />
        {selected?.detail && <small>{selected.detail}</small>}
        <Select.Icon className="dropdownArrow"><ChevronDown size={18} /></Select.Icon>
      </Select.Trigger>
      <Select.Portal container={container}>
        <Select.Positioner
          className="dropdownPosition"
          positionMethod="fixed"
          alignItemWithTrigger={false}
          align="start"
          sideOffset={6}
          collisionPadding={10}
        >
          <Select.Popup className="dropdownPopup">
            <Select.List className="dropdownList" aria-label={label}>
              {options.map((item) => (
                <Select.Item
                  key={item.value}
                  value={item.value}
                  disabled={item.disabled}
                  className="dropdownItem"
                >
                  <Select.ItemText>{item.label}</Select.ItemText>
                  {item.detail && <small>{item.detail}</small>}
                  <Select.ItemIndicator className="dropdownCheck">
                    <Check size={17} />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
