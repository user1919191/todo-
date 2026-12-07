export const GROUP_COLORS = ['#3182CE', '#2F855A', '#C2850B', '#C53030', '#6B46C1', '#0F766E', '#8E8E93', '#D97706'];

const COLOR_NAMES = ['蓝', '绿', '琥珀', '红', '紫', '青', '灰', '橙'];

interface ColorSwatchesProps {
  value: string | null;
  label: string;
  disabled?: boolean;
  onPick: (color: string) => void;
}

export default function ColorSwatches({ value, label, disabled, onPick }: ColorSwatchesProps) {
  return (
    <div className="pset-swatches" role="group" aria-label={label}>
      {GROUP_COLORS.map((color, index) => (
        <button
          key={color}
          type="button"
          className="pset-swatch"
          style={{ background: color }}
          aria-pressed={value?.toLowerCase() === color.toLowerCase()}
          aria-label={`颜色：${COLOR_NAMES[index]}`}
          disabled={disabled}
          onClick={() => onPick(color)}
        />
      ))}
    </div>
  );
}
