export interface ContractFile {
  /** Unique in the upload, because the API names files by it. */
  name: string;
  file: File;
  /** Base64. */
  content: string;
}

export interface ReadFiles {
  contracts: ContractFile[];
  /** Why some files were left out, ready to show. */
  notes: string[];
}

/** Reads the dropped files. The ones that are not Word documents are left out with a note. */
export async function readFiles(files: File[], takenNames: string[]): Promise<ReadFiles> {
  const contracts: ContractFile[] = [];
  const notes: string[] = [];
  for (const file of files) {
    const refusal = refusalFor(file.name);
    if (refusal) {
      notes.push(refusal);
      continue;
    }
    try {
      const content = await toBase64(file);
      contracts.push({ name: uniqueName(file.name, [...takenNames, ...contracts.map(({ name }) => name)]), file, content });
    } catch {
      notes.push(`${file.name} could not be opened, so we left it out.`);
    }
  }
  return { contracts, notes };
}

export function refusalFor(name: string): string | null {
  // Word keeps a hidden "~$" file beside each document that is open.
  if (name.startsWith('~$')) return `${name} is a temporary file of Word, so we left it out.`;
  if (/\.docx$/i.test(name)) return null;
  if (/\.doc$/i.test(name)) return `${name} is an older Word file, so we left it out. Save it in Word as .docx, then add it.`;
  return `${name} is not a Word document (.docx), so we left it out.`;
}

/** Files from different folders can have the same name. */
export function uniqueName(name: string, taken: string[]): string {
  let unique = name;
  for (let count = 2; taken.includes(unique); count++) unique = name.replace(/(\.docx)$/i, ` (${count})$1`);
  return unique;
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    // The result is "data:<type>;base64,<content>".
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
