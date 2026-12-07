/** Recognises page titles that describe a failure or a refusal, rather than the page. */
const STARTS_WITH_STATUS = /^\s*(?:(?:error|http(?:\s*error)?|status)\s*:?\s*)?[45]\d\d\b/i;
const DESCRIBES_FAILURE = /captcha|just a moment|access denied|attention required|are you (?:a )?(?:human|robot)|^\s*forbidden\b|\bnot found\b|^\s*error\s*(?:$|:|\d)|bad gateway|gateway time-?\s?out|service (?:temporarily )?unavailable|internal server error|too many requests|\b[45]\d\d (?:error|forbidden|not found)\b/i;

export function isErrorTitle(title: string | undefined): boolean {
  return !!title && (STARTS_WITH_STATUS.test(title) || DESCRIBES_FAILURE.test(title));
}
