/** A figure with its unit as Turkish writes it: "72,5 kg", but "%31,6", "45°" and "7/10". */
const unitText = (figure: string, unit: string | null): string =>
  unit === null || unit === ""
    ? figure
    : unit === "%"
      ? `%${figure}`
      : unit === "°" || unit.startsWith("/")
        ? `${figure}${unit}`
        : `${figure} ${unit}`;

export { unitText };
