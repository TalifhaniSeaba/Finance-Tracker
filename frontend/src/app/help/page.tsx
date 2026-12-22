"use client";

import Link from "next/link";
import DashboardNavbar from "../components/DashboardNavbar";

const faqs = [
  {
    question: "How do I connect a bank account?",
    answer: "Open Overview, choose Add account, then select Banklink or statement upload. Follow the consent or upload steps before your transactions appear.",
  },
  {
    question: "Why is a transaction not classified?",
    answer: "New or unusual transactions may need review. Open Transactions and correct the category. Future matching transactions may then be classified more accurately.",
  },
  {
    question: "How does the budget forecast work?",
    answer: "The Budget page combines your current spending pace, recent statement history, and fixed remaining envelope amounts to estimate month-end spending.",
  },
  {
    question: "How are savings goals linked?",
    answer: "Create a goal, select a bank account, and use manual contributions or eligible automatic contributions. Finats never moves money automatically.",
  },
];

export default function HelpPage() {
  return (
    <div className="dashboard-shell">
      <DashboardNavbar />
      <main className="dashboard-main">
        <section className="support-page">
          <header className="support-hero">
            <p className="dashboard-kicker">FINATS support</p>
            <h1>How can we help?</h1>
            <p>Find quick answers, learn the tools, or contact the support team.</p>
          </header>

          <div className="support-layout">
            <section>
              <h2>Popular questions</h2>
              <div className="support-faq">
                {faqs.map((faq) => (
                  <details key={faq.question}>
                    <summary>{faq.question}</summary>
                    <p>{faq.answer}</p>
                  </details>
                ))}
              </div>
            </section>

            <aside className="support-card">
              <h2>Contact us</h2>
              <p>Send us a question, report a problem, or share feedback.</p>
              <a className="button button--primary" href="mailto:u23657350@tuks.co.za?subject=FINATS%20support%20request">
                Email support
              </a>
              <div className="support-links">
                <Link href="/dashboard">Import or manage accounts</Link>
                <Link href="/budget">Learn your budget</Link>
                <Link href="/savinggoals">Manage savings goals</Link>
                <Link href="/settings">Privacy and account settings</Link>
              </div>
            </aside>
          </div>

          <section className="support-guides" aria-label="Quick guides">
            <article><span>1</span><div><h3>Connect</h3><p>Add a statement or link a bank account.</p></div></article>
            <article><span>2</span><div><h3>Review</h3><p>Check spending categories and imported transactions.</p></div></article>
            <article><span>3</span><div><h3>Plan</h3><p>Build envelopes and track your savings goals.</p></div></article>
          </section>
        </section>
      </main>
    </div>
  );
}
