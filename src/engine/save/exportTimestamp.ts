export function exportTimestamp(date: Date): string {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    ...[date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()]
      .map(value => String(value).padStart(2, "0"))
  ].join("");
}
