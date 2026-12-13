import { afterAll, expect, test, vi } from 'vitest';
import { readFiles, refusalFor, uniqueName } from './files';

// Node has File but no FileReader. This has only what files.ts uses.
vi.stubGlobal('FileReader', class {
  result = '';
  error: unknown = null;
  onload = () => {};
  onerror = () => {};
  readAsDataURL(file: File) {
    file.arrayBuffer().then(
      (content) => { this.result = `data:${file.type};base64,${Buffer.from(content).toString('base64')}`; this.onload(); },
      (error: unknown) => { this.error = error; this.onerror(); },
    );
  }
});
afterAll(() => { vi.unstubAllGlobals(); });

const file = (name: string, content = name) => new File([content], name);

test('Word files are read in order as base64, with a different name for each', async () => {
  const { contracts, notes } = await readFiles([file('a.docx', 'one'), file('B.DOCX', 'two'), file('a.docx', 'three')], ['a.docx']);

  expect(notes).toEqual([]);
  expect(contracts.map(({ name, content }) => [name, Buffer.from(content, 'base64').toString()])).toEqual([
    ['a (2).docx', 'one'], ['B.DOCX', 'two'], ['a (3).docx', 'three'],
  ]);
});

test('other files are left out with a note, and the rest is still read', async () => {
  const unreadable = Object.assign(file('folder.docx'), { arrayBuffer: () => Promise.reject(new Error('Not a file')) });
  const { contracts, notes } = await readFiles([file('~$a.docx'), file('old.doc'), file('scan.pdf'), unreadable, file('a.docx')], []);

  expect(contracts.map(({ name }) => name)).toEqual(['a.docx']);
  expect(notes.map((note) => note.split(' ')[0])).toEqual(['~$a.docx', 'old.doc', 'scan.pdf', 'folder.docx']);
});

test('an older Word file gets its own advice', () => {
  expect(refusalFor('old.DOC')).toContain('Save it in Word as .docx');
  expect(refusalFor('A.DOCX')).toBeNull();
});

test('a name that is already numbered gets the next number', () => {
  expect(uniqueName('a.docx', ['a.docx', 'a (2).docx'])).toBe('a (3).docx');
});
