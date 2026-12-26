interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly T[];
  format: (option: T) => string;
  value: T;
  onChange: (option: T) => void;
  disabled?: boolean;
}

export function SegmentedControl<T extends string>({
  label, options, format, value, onChange, disabled,
}: SegmentedControlProps<T>) {
  return (
    <div className="segmented-control" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className="segmented-control__item"
          disabled={disabled}
          onClick={() => onChange(option)}
          aria-pressed={option === value}
        >
          {format(option)}
        </button>
      ))}
    </div>
  );
}
