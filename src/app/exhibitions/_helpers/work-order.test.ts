import { describe, expect, it } from 'vitest';
import { sortWorks } from './work-order';

const w = (title: string | null, artist_name: string | null, creation_date: string | null) => ({
  title,
  artist_name,
  creation_date,
});

describe('sortWorks', () => {
  const works = [
    w('Blue', 'Mary Smith', '2021'),
    w('apple', 'Ann Adams', 'circa 1998'),
    w(null, null, null),
    w('Work 10', 'Ann Adams', '2021-05-01'),
    w('Work 2', 'Ann Adams', null),
  ];

  it('sorts by artist last name, then title, blanks last', () => {
    expect(sortWorks(works, 'artist').map((x) => x.title)).toEqual(['apple', 'Work 2', 'Work 10', 'Blue', null]);
  });

  it('sorts by title, case-insensitive and numeric', () => {
    expect(sortWorks(works, 'title').map((x) => x.title)).toEqual(['apple', 'Blue', 'Work 2', 'Work 10', null]);
  });

  it('sorts by year, keeping ties in their current order and undated last', () => {
    expect(sortWorks(works, 'year').map((x) => x.title)).toEqual(['apple', 'Blue', 'Work 10', null, 'Work 2']);
  });
});
