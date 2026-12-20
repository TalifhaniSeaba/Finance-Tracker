import DashboardNavbar from "../components/DashboardNavbar";
import SavingsGoalsView from "../components/savinggoalscomp";

export const metadata = { title: "Savings goals" };

export default function SavingsGoalsPage() {
  return (
    <div className="dashboard-shell">
      <DashboardNavbar />
      <main className="dashboard-main">
        <SavingsGoalsView />
      </main>
    </div>
  );
}