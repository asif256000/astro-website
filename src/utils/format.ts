export type DateFormat = 'YYYY-MM' | 'YYYY-MMM' | 'YYYY-MM-DD' | 'YYYY-Mon-DD';

export const formatDate = (dateString: string | null | undefined, format: DateFormat = 'YYYY-MM'): string => {
    if (!dateString) return '';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;

    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    // UTC + fixed locale, like the getters above: the local time zone can shift
    // a 1st-of-month date into the previous month's name.
    const shortMonth = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });

    switch (format) {
        case 'YYYY-MMM':
            return `${year}-${shortMonth}`;
        case 'YYYY-MM-DD':
            return `${year}-${month}-${day}`;
        case 'YYYY-Mon-DD':
            return `${year}-${shortMonth}-${day}`;
        case 'YYYY-MM':
        default:
            return `${year}-${month}`;
    }
};

export const isFutureDate = (dateString: string | null | undefined): boolean => {
    if (!dateString) return false;
    const d = new Date(dateString);
    return !isNaN(d.getTime()) && d > new Date();
};
