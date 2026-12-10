import ky from 'ky';

const REQUEST_TIMEOUT = 10_000;

export const api = ky.create({
    baseUrl: `${location.origin}/api/`,
    retry: 0,
    timeout: REQUEST_TIMEOUT,
});
