import assert from 'node:assert/strict';
import {
  BROWSE_STATUSES,
  BROWSE_TYPES,
  EMPTY_FILTER,
  GENRES,
  YEARS,
  browseQuery,
  filterSummary,
} from './browse';

// Page 1 with no filter is the plain listing, and its key is the cached one
assert.equal(browseQuery(EMPTY_FILTER, 1), '/catalogo?page=1');

// All four at once: the route reads every key from the same request
assert.equal(
  browseQuery({ genre: 'ciencia-ficcion', type: 'pelicula', status: 'emision', year: 2020 }, 3),
  '/catalogo?genre=ciencia-ficcion&category=pelicula&status=emision&minYear=2020&maxYear=2020&page=3',
);

// A single filter travels alone: the route ignores absent keys
assert.equal(
  browseQuery({ ...EMPTY_FILTER, year: 2014 }, 2),
  '/catalogo?minYear=2014&maxYear=2014&page=2',
);

// Pagination is part of the query, so two pages are two different requests
assert.notEqual(browseQuery(EMPTY_FILTER, 1), browseQuery(EMPTY_FILTER, 2));

assert.equal(filterSummary(EMPTY_FILTER), null, 'nothing picked, nothing to show');
assert.equal(filterSummary({ ...EMPTY_FILTER, genre: 'accion' }), 'Acción');
assert.equal(filterSummary({ ...EMPTY_FILTER, type: 'pelicula', year: 2020 }), '2 filtros');
assert.equal(filterSummary({ ...EMPTY_FILTER, status: 'proximamente' }), 'Próximamente');
assert.equal(filterSummary({ ...EMPTY_FILTER, status: 'proximamente', year: 1999 }), '2 filtros');

// Lists come from the site's own selects
assert.equal(GENRES.length, 46);
assert.ok(GENRES.every((genre) => /^[a-z0-9-]+$/.test(genre.value)), 'genre values are slugs');
assert.equal(BROWSE_TYPES.length, 5);
assert.deepEqual(BROWSE_STATUSES.map((status) => status.value), ['finalizado', 'emision', 'proximamente']);
assert.equal(YEARS[0], new Date().getFullYear(), 'the year list starts at the current year');
assert.equal(YEARS[YEARS.length - 1], 1990, 'and ends where the site\'s list ends');
assert.equal(new Set(YEARS).size, YEARS.length, 'no repeated year');

console.log('browse ok');
