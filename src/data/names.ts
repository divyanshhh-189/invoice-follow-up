/** Two names with the same key are the same to a person: case, width and spacing do not count. */
export const nameKey = (text: string): string => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
