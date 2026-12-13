interface Props {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, label, disabled }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-[background-color,border-color,box-shadow] duration-200 disabled:cursor-wait disabled:opacity-50 ${
        checked
          ? "border-accent bg-accent/80 shadow-[0_0_18px_-4px_var(--color-accent)]"
          : "border-white/10 bg-white/5 hover:bg-white/10"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 size-[18px] rounded-full bg-white shadow-md transition-transform duration-200 ease-out ${
          checked ? "translate-x-5" : ""
        }`}
      />
    </button>
  );
}
