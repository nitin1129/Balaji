/** Help: the support email and phone line, the WhatsApp button, and the small status toast. */
/** The support email and phone from Admin -> Settings; either one left empty there is left out here. */
export function SupportLine({ email, phone, tel }: { email: string | null; phone: string | null; tel: string | null }) {
  if (!email && !phone) return null;
  return (
    <footer className="support">
      {email ? (
        <a id="support-email" href={`mailto:${email}`}>
          {email}
        </a>
      ) : null}
      {email && phone ? <span aria-hidden="true">·</span> : null}
      {phone && tel ? (
        <a id="support-phone" href={`tel:${tel}`}>
          {phone}
        </a>
      ) : null}
    </footer>
  );
}

/** Shown only when Admin -> Settings has a support phone (used as the WhatsApp number). */
export function WhatsAppButton({ whatsapp, text }: { whatsapp: string; text: string }) {
  return (
    <a className="wa" id="wa" href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(`${text} `)}`} target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.98L2 22l5.17-1.5A9.9 9.9 0 1 0 12.04 2zm0 18.1a8.2 8.2 0 0 1-4.17-1.14l-.3-.18-3.07.89.9-2.98-.2-.31a8.2 8.2 0 1 1 6.84 3.72zm4.5-6.13c-.25-.12-1.46-.72-1.69-.8-.23-.08-.39-.12-.55.12-.16.25-.63.8-.78.97-.14.16-.29.18-.53.06a6.7 6.7 0 0 1-1.98-1.220 7.4 7.4 0 0 1-1.37-1.7c-.14-.25 0-.38.11-.5.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.55-1.33-.76-1.82-.2-.48-.4-.41-.55-.42h-.47a.9.9 0 0 0-.65.3 2.7 2.7 0 0 0-.85 2.02 4.7 4.7 0 0 0 .99 2.5 10.8 10.8 0 0 0 4.14 3.66c.58.25 1.03.4 1.38.51.58.18 1.11.16 1.53.1.47-.07 1.46-.6 1.66-1.17.2-.58.2-1.07.15-1.17-.06-.1-.22-.17-.47-.29z" /></svg>
      <span>Help</span>
    </a>
  );
}

export function Toast() {
  return <p className="toast" id="toast" role="status" hidden />;
}
