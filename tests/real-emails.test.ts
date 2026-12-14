import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EmailMessage } from '../src/lib/types';
import { explainEmail, parseEmail } from '../src/parse';

/**
 * Emails users reported as misread, as the app's "Copy the text Flightdroid read" button gave
 * them, with names, account numbers and booking codes replaced.
 */
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

describe('reported emails', () => {
  it('JetBlue, Spanish: codes on their own lines, flight number below them', () => {
    const email: EmailMessage = {
      id: 'r1',
      subject: 'Confirmación de reservación para ALEX TRAVELER - QWZXPL',
      from: 'JetBlue <jetblueairways@needtoknow.jetblue.com>',
      date: Date.UTC(2025, 11, 22),
      text: fixture('real-jetblue-es.txt'),
    };
    expect(explainEmail(email).reason).toBeUndefined();
    expect(parseEmail(email)).toEqual([
      expect.objectContaining({ airline: 'B6', flightNumber: '1532', from: 'CTG', to: 'JFK', departure: '2026-03-14T15:15', arrival: '2026-03-14T21:15', confirmation: 'QWZXPL' }),
    ]);
  });
});

describe('reported PDFs', () => {
  it('LATAM receipt PDF: airport names wrapped down table columns, "p. m." on the line below', async () => {
    const { explainText } = await import('../src/parse');
    const email: EmailMessage = { id: 'r2', subject: 'Ya compraste tu viaje a Santa Marta', from: 'LATAM Airlines <info@info.latam.com>', date: Date.UTC(2026, 0, 21) };
    const result = explainText(fixture('real-latam-es-pdf.txt'), email, 'Comprobante-LATAM.pdf');
    expect(result.reason).toBeUndefined();
    expect(result.flights).toEqual([
      expect.objectContaining({ airline: 'LA', flightNumber: '4154', from: 'BOG', to: 'SMR', departure: '2026-03-01T12:45', arrival: '2026-03-01T14:17' }),
    ]);
  });
});

describe('reported emails (continued)', () => {
  it('Air Canada: two legs per date header, date-line crossing, airport-list footnote', () => {
    const email: EmailMessage = {
      id: 'r3',
      subject: 'Air Canada - 26 Nov 2026: Newark - Sydney (Booking reference: ZXQWPL)',
      from: 'Air Canada <notification@notification.aircanada.ca>',
      date: Date.UTC(2026, 8, 21),
      text: fixture('real-aircanada-en.txt'),
    };
    expect(parseEmail(email).map((f) => `${f.airline}${f.flightNumber} ${f.from}-${f.to} ${f.departure} ${f.arrival} ${f.confirmation}`)).toEqual([
      'AC549 EWR-YVR 2026-11-26T18:15 2026-11-26T22:11 ZXQWPL',
      'AC33 YVR-SYD 2026-11-26T23:50 2026-11-28T09:35 ZXQWPL',
      'AC34 SYD-YVR 2026-12-14T11:20 2026-12-14T07:45 ZXQWPL',
      'AC548 YVR-EWR 2026-12-14T09:45 2026-12-14T16:49 ZXQWPL',
    ]);
  });
});

describe('reported false positives', () => {
  it('a reply in a group thread suggesting flights for other people is not a booking', () => {
    const email: EmailMessage = {
      id: 'r4',
      subject: 'Re: Bahamas trip itinerary',
      from: 'Alex Traveler <alex@example.com>',
      date: Date.UTC(2021, 11, 19),
      text: fixture('real-reply-thread.txt'),
    };
    const result = explainEmail(email);
    expect(result.flights).toEqual([]);
    expect(result.reason).toMatch(/Replies/);
    // A forwarded confirmation still counts.
    const forwarded = { ...email, subject: 'Fwd: Your trip confirmation', text: 'Confirmation code: QWERTY\nAA 495\nSat, Jan 15, 2022\nJFK 6:00 AM\nCLT 8:05 AM' };
    expect(parseEmail(forwarded)).toEqual([expect.objectContaining({ flightNumber: '495', from: 'JFK', to: 'CLT' })]);
  });
});

describe('reported false positives (continued)', () => {
  it('the same suggestion list in the thread\'s first message, or forwarded, is not a booking either', () => {
    const text = fixture('real-reply-thread.txt').replace(/^[\s\S]*?wrote:\n/, '');
    for (const subject of ['Bahamas trip itinerary', 'Fwd: Bahamas trip itinerary']) {
      const email: EmailMessage = { id: 'r5', subject, from: 'Sam Friend <sam.friend@gmail.com>', date: Date.UTC(2021, 11, 18), text };
      expect(parseEmail(email)).toEqual([]);
    }
  });

  it('a booking forwarded by a person still counts when it has a code or times', () => {
    const email: EmailMessage = {
      id: 'r6',
      subject: 'Fwd: Your trip confirmation',
      from: 'Sam Friend <sam.friend@gmail.com>',
      date: Date.UTC(2022, 0, 2),
      text: 'Confirmation code: QWERTY\nAA 495\nSat, Jan 15, 2022\nJFK 6:00 AM\nCLT 8:05 AM',
    };
    expect(parseEmail(email)).toEqual([expect.objectContaining({ flightNumber: '495', from: 'JFK', to: 'CLT' })]);
  });
});

describe('reported emails (airline codes)', () => {
  it('Norse: airline code with a digit (Z0), not in the old airline list', () => {
    const email: EmailMessage = {
      id: 'r7',
      subject: 'Your booking confirmation PLMQWE',
      from: 'Norse <support@flynorse.com>',
      date: Date.UTC(2025, 7, 29),
      text: fixture('real-norse-en.txt'),
    };
    expect(parseEmail(email)).toEqual([
      expect.objectContaining({ airline: 'Z0', flightNumber: '702', from: 'JFK', to: 'LGW', departure: '2025-11-07T18:05', arrival: '2025-11-08T06:00', confirmation: 'PLMQWE' }),
    ]);
  });

  it('accepts an unknown airline code right after the word "Flight"', () => {
    const text = 'Booking confirmation ABC123\nFlight Q7 455\nMon, 3 Mar 2025\nJFK 10:00\nLHR 22:00';
    expect(parseEmail({ id: 'x', subject: 'Itinerary', from: 'Some Air <noreply@someair.example>', date: Date.UTC(2025, 0, 1), text })).toEqual([
      expect.objectContaining({ airline: 'Q7', flightNumber: '455', from: 'JFK', to: 'LHR' }),
    ]);
  });
});
