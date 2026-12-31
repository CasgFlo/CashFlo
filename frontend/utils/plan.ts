/** Address of the plan, with how many minutes the phone's clock is ahead of UTC (Poland in winter: 60). */
export const planUrl = () => `/plan?offset=${-new Date().getTimezoneOffset()}`;
export const advisorUrl = (path = '') => `/advisor${path}?offset=${-new Date().getTimezoneOffset()}`;
