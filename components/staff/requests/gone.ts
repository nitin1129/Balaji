/* A refusal that means the request is no longer there to decide: it was decided, its hold ran out
   or was let go, or it is not this person's (told as "We could not find that request"). Such a card
   leaves the list; any other failure (the server, the connection, a seat problem) keeps the card and
   says what happened. Shared by the board and the approve sheet. */

const GONE = /Already decided|has run out|was let go|no longer waiting|could not find that request/;

export function isGone(message: string): boolean {
  return GONE.test(message);
}
