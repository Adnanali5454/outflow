/**
 * Ready-made sequences to start from. Every word is a placeholder to rewrite in your own voice; the structure
 * (gaps, threads, branches) is the useful part. Browser-safe.
 */
import type { SequenceGraph, SequenceSettings } from "./graph"

export interface Starter { key: string; name: string; description: string; graph: SequenceGraph; settings: SequenceSettings }

const at = (x: number, y: number) => ({ x, y })

export const STARTERS: Starter[] = [
  {
    key: "three-touch",
    name: "Three-touch cold intro",
    description: "A short first email, a nudge in the same thread three days later, and a polite close-out a week after that. Stops the moment they reply.",
    settings: { daily_cap: 40, send_from_hour: 9, send_to_hour: 17, skip_weekends: true, stop_on_reply: true },
    graph: {
      nodes: [
        { id: "e1", type: "email", position: at(0, 0), config: { subject: "Quick question about {{company|your team}}", body: "Hi {{first_name|there}},\n\nI work with teams like {{company|yours}} on [the problem you solve]. One line on why it might matter to you.\n\nWould a 15-minute call next week be useful?\n\nThanks,\n[Your name]" } },
        { id: "w1", type: "wait", position: at(0, 140), config: { wait: { value: 3, unit: "days", until_hour: 10 } } },
        { id: "e2", type: "email", position: at(0, 280), config: { same_thread: true, body: "Hi {{first_name|there}}, just bringing this back to the top of your inbox. Is this something you look after?" } },
        { id: "w2", type: "wait", position: at(0, 420), config: { wait: { value: 7, unit: "days", until_hour: 10 } } },
        { id: "e3", type: "email", position: at(0, 560), config: { same_thread: true, body: "Hi {{first_name|there}}, I will stop here so I do not crowd your inbox. If the timing is better later, just reply and I will pick it up.\n\nAll the best,\n[Your name]" } },
      ],
      edges: [{ from: "e1", to: "w1" }, { from: "w1", to: "e2" }, { from: "e2", to: "w2" }, { from: "w2", to: "e3" }],
    },
  },
  {
    key: "click-branch",
    name: "Follow the click",
    description: "Sends one email with a link, waits up to four days for a click, then sends a different follow-up to people who clicked than to those who did not.",
    settings: { daily_cap: 40, send_from_hour: 9, send_to_hour: 17, skip_weekends: true, stop_on_reply: true },
    graph: {
      nodes: [
        { id: "e1", type: "email", position: at(150, 0), config: { subject: "A two-minute read for {{company|your team}}", body: "Hi {{first_name|there}},\n\nWe wrote up how [a similar team] handled [the problem]: [the short version](https://example.com/case-study).\n\nWorth a look?\n\n[Your name]" } },
        { id: "w1", type: "wait", position: at(150, 140), config: { wait: { until_event: "clicked", timeout_value: 4, timeout_unit: "days" } } },
        { id: "if1", type: "if", position: at(150, 280), config: { condition: { kind: "message", event: "clicked" } } },
        { id: "e2", type: "email", position: at(0, 420), config: { same_thread: true, body: "Hi {{first_name|there}}, glad the write-up was useful. Want me to walk you through how it would look at {{company|your company}}?" } },
        { id: "s1", type: "add_score", position: at(0, 560), config: { points: 10 } },
        { id: "e3", type: "email", position: at(300, 420), config: { same_thread: true, body: "Hi {{first_name|there}}, no worries if now is not the time. Is someone else on your team closer to this?" } },
      ],
      edges: [{ from: "e1", to: "w1" }, { from: "w1", to: "if1" }, { from: "if1", to: "e2", label: "yes" }, { from: "if1", to: "e3", label: "no" }, { from: "e2", to: "s1" }],
    },
  },
  {
    key: "subject-test",
    name: "Subject line test",
    description: "Splits people 50/50 between two first emails so you can compare reply rates, then joins both halves into one follow-up.",
    settings: { daily_cap: 50, send_from_hour: 9, send_to_hour: 17, skip_weekends: true, stop_on_reply: true },
    graph: {
      nodes: [
        { id: "sp", type: "split", position: at(150, 0), config: { percent_a: 50 } },
        { id: "ea", type: "email", position: at(0, 140), config: { subject: "{{first_name|Hi}}, a question", body: "Hi {{first_name|there}},\n\n[Version A of your opening.]\n\n[Your name]" } },
        { id: "eb", type: "email", position: at(300, 140), config: { subject: "Idea for {{company|your team}}", body: "Hi {{first_name|there}},\n\n[Version B of your opening.]\n\n[Your name]" } },
        { id: "w1", type: "wait", position: at(150, 280), config: { wait: { value: 4, unit: "days", until_hour: 10 } } },
        { id: "e2", type: "email", position: at(150, 420), config: { same_thread: true, body: "Hi {{first_name|there}}, any thoughts on this?" } },
      ],
      edges: [{ from: "sp", to: "ea", label: "a" }, { from: "sp", to: "eb", label: "b" }, { from: "ea", to: "w1" }, { from: "eb", to: "w1" }, { from: "w1", to: "e2" }],
    },
  },
]
