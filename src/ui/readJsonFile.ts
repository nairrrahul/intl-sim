export async function readJsonFile(file: File): Promise<unknown> {
  const source = await file.text();
  try {
    return JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error(`${file.name} does not contain valid JSON.`);
  }
}
