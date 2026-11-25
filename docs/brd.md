# teamspace · Business Requirements Document

**Version:** 1.0 · **Status:** Approved for MVP · **Owner:** Business sponsor (Head of Engineering)
**Related:** `docs/prd.md` (product requirements derived from this document)

---

## 1. Executive summary

Mid-sized companies lose decisions and context across email, personal chat apps and meetings. teamspace is a team messaging platform: conversations happen in topic-based channels, history is kept, and access is controlled by clear rules. The MVP targets companies of 20–500 people that need more control than consumer chat apps give them, without a heavy enterprise rollout.

---

## 2. Business problem

| # | Problem | Evidence / impact |
|---|---|---|
| P1 | Decisions are scattered across email, WhatsApp groups and meetings | Teams can't find why something was decided; work is repeated |
| P2 | New joiners can't catch up | Onboarding depends on someone forwarding old threads |
| P3 | Sensitive conversations leak | Finance and HR topics are discussed in groups with the wrong people in them |
| P4 | External contractors get too much or too little access | Either added to everything, or left out and emailed separately |
| P5 | Existing enterprise tools are slow to adopt | Weeks of setup and training before any value |

---

## 3. Business objectives

| ID | Objective | Measure | Target |
|---|---|---|---|
| BO-1 | Move team conversations into one place | Weekly active members ÷ invited members | ≥ 70% within 90 days of launch |
| BO-2 | Keep conversations organised by topic | Members active in 3 or more channels in a week | ≥ 50% of weekly active members |
| BO-3 | Make collaboration feel immediate | Message delivery time, p95 | < 1 second |
| BO-4 | Keep private conversations private | Unauthorised posts or reads in private channels | 0 |
| BO-5 | Fast time to value | Time from workspace creation to first 10 members active | < 1 day |

---

## 4. Stakeholders

| Stakeholder | Interest | Involvement |
|---|---|---|
| Head of Engineering (sponsor) | Team productivity, fewer lost decisions | Approves scope and budget |
| Team members | An easy, fast place to talk and catch up | Primary users; feedback in pilot |
| Team leads / workspace admins | Control over who joins and what they see | Configure workspace; pilot users |
| Security & compliance | Access control, auditability | Reviews permission model and audit log |
| External contractors (guests) | Access to only their project channels | Pilot users for guest access |
| Engineering team | Buildable scope, clear requirements | Builds the product |
| IT / operations | Reliable, deployable, monitorable service | Runs staging and production |

---

## 5. Scope

### 5.1 In scope (MVP)

- Sign-in and workspaces
- Inviting members and guests
- Public and private channels
- Real-time messaging, threads and @mentions
- Presence, typing indicators, unread tracking
- Audit logging of permission-related events

### 5.2 Later phases

- Direct messages
- Search
- Notification centre
- File attachments
- Admin audit history screen
- Custom roles
- Single sign-on (SSO)

### 5.3 Out of scope

- Voice and video calls
- Third-party integrations and bots
- Native mobile apps (the web app must work on narrow screens)

---

## 6. Business requirements

Each business requirement is detailed in the PRD section shown.

| ID | Business requirement | Priority | PRD |
|---|---|---|---|
| BR-01 | People join only by invitation, with a role that sets what they can access. | Must | §4.1, §4.7 |
| BR-02 | Conversations are organised in channels by topic, which anyone allowed can find and join. | Must | §4.2 |
| BR-03 | Some channels are private: only their members can read or post in them. | Must | §4.2, §4.3 |
| BR-04 | External guests access only the channels they are invited to. | Must | §4.2, §4.7 |
| BR-05 | Messages reach everyone in a channel in real time and stay in the history. | Must | §4.4 |
| BR-06 | Side discussions can happen without flooding the main channel. | Must | §4.5 |
| BR-07 | People can draw someone's attention directly. | Must | §4.5 |
| BR-08 | People can see what they've missed and who is around. | Should | §4.6 |
| BR-09 | Permission-related events are recorded for later investigation. | Must | §4.3, §5 |
| BR-10 | The product works on desktop and narrow screens and meets accessibility standards. | Must | §5 |

---

## 7. Business rules

| ID | Rule |
|---|---|
| RULE-1 | A workspace has three roles: member, admin and guest. |
| RULE-2 | Only admins can invite people to the workspace. |
| RULE-3 | A guest must be invited to at least one channel and sees nothing else. |
| RULE-4 | Private channel content is never shown to non-members. |
| RULE-5 | Admins may join any channel. Joining a private channel is recorded in the audit log. |
| RULE-6 | Messages stay attributed to their author after the author leaves a channel. |
| RULE-7 | Invitations expire after 7 days. |

---

## 8. Constraints

- Web application only for the MVP.
- Workspaces of up to 500 members and 200 channels.
- Email and password sign-in for the MVP; SSO later.
- Permission checks must be enforced on the server, not only in the interface.
- WCAG 2.1 AA accessibility.

---

## 9. Assumptions

- Companies adopting teamspace already use email, so invitations go by email.
- Most use is during working hours on desktop; narrow-screen use is secondary but must work.
- Message history is kept indefinitely in the MVP; a retention policy comes later.

---

## 10. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Teams keep using their old chat groups | BO-1 missed | Fast setup (BO-5); invite flows that bring whole teams in at once |
| Private channel content leaks through a bug | Trust loss; BO-4 missed | Server-side checks, audit log, tests traced to AC-14 |
| Real-time delivery is slow at scale | BO-3 missed | Performance target in NFRs; load testing before launch |
| Guests see more than intended | Compliance issue | RULE-3, guest-specific acceptance criteria and tests |

---

## 11. Success criteria for the MVP

The MVP is successful if, 90 days after launch, BO-1 to BO-4 meet their targets in at least three pilot companies, and no private-channel access incident has been reported.

---

## 12. Approval

| Role | Name | Date |
|---|---|---|
| Business sponsor | [name] | [date] |
| Product owner | [name] | [date] |
| Engineering lead | [name] | [date] |
