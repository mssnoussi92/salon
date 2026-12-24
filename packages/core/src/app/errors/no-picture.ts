/**
 * The `details` of a FORMAT_UNSUPPORTED whose sound plays and whose picture this device can't show
 * (CHORE-CARDS-18): the classifier writes it, the error table reads it (condition `no-picture`), and
 * the Details line shows it as it is. A frozen AppError has no other place for it. In a file of its
 * own: the classifier is in the first download, the table isn't.
 */
export const NO_PICTURE = 'no picture';
