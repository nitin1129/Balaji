'use client';

import { useState } from 'react';

const CITIES = ['Bengaluru', 'Chennai', 'Coimbatore', 'Hyderabad', 'Kochi', 'Madurai', 'Mangaluru', 'Mumbai', 'Mysuru', 'Pune', 'Thiruvananthapuram', 'Vijayawada'];

/** The booking form: from, to, date, passengers. It checks what it can on the device; searching
 *  and paying arrive with the booking backend. */
export default function BookingForm() {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [date, setDate] = useState(today);
  const [seats, setSeats] = useState(1);
  const [note, setNote] = useState('');

  const swap = () => { setFrom(to); setTo(from); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!from || !to) return setNote('Choose where you are starting from and where you are going.');
    if (from === to) return setNote('The start and the destination are the same. Pick a different destination.');
    setNote(`Booking opens soon. We will keep ${seats} seat${seats > 1 ? 's' : ''} from ${from} to ${to} in mind.`);
  };

  return (
    <form className="book" onSubmit={submit} noValidate>
      <div className="book__route">
        <label className="book__field">
          <span>From</span>
          <select value={from} onChange={(e) => setFrom(e.target.value)} required>
            <option value="">Choose a city</option>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <button className="book__swap" type="button" onClick={swap} aria-label="Swap start and destination">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <label className="book__field">
          <span>To</span>
          <select value={to} onChange={(e) => setTo(e.target.value)} required>
            <option value="">Choose a city</option>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <div className="book__row">
        <label className="book__field">
          <span>Date of journey</span>
          <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="book__field book__field--small">
          <span>Passengers</span>
          <input type="number" min={1} max={6} value={seats} onChange={(e) => setSeats(Math.max(1, Math.min(6, +e.target.value || 1)))} />
        </label>
      </div>
      <button className="book__go" type="submit">Find buses</button>
      <p className="book__note" role="status">{note}</p>
    </form>
  );
}
