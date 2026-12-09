// Admin overview charts (QA PERF-002): own chunk, so recharts loads only when the overview shows.
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

export function ExpertsByFieldChart({ data, isLight }: { data: Array<{ name: string; value: number }>; isLight: boolean }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ left: 10 }}>
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis dataKey="name" type="category" width={140} tick={{ fill: isLight ? "#475569" : "#94A3B8", fontSize: 11 }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={{ background: isLight ? "#FFFFFF" : "#0B1119", border: isLight ? "1px solid #CBD5E1" : "1px solid rgba(201,160,99,0.3)", borderRadius: 8, fontSize: 12, color: isLight ? "#0F172A" : "#F4EFEA" }} labelStyle={{ color: isLight ? "#0F172A" : "#F4EFEA" }} />
        <Bar dataKey="value" name="Experts" fill={isLight ? "#D97706" : "#C9A063"} radius={[0, 4, 4, 0]} barSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function MoneyFlowChart({ kpis, isLight }: { kpis: { clientPayments: number; expertPayouts: number }; isLight: boolean }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={[
        { name: "Client payments", value: kpis.clientPayments },
        { name: "Expert payouts", value: kpis.expertPayouts },
        { name: "Platform margin", value: kpis.clientPayments - kpis.expertPayouts }
      ]}>
        <CartesianGrid stroke={isLight ? "rgba(0,0,0,0.06)" : "rgba(244,239,234,0.06)"} vertical={false} />
        <XAxis dataKey="name" tick={{ fill: isLight ? "#475569" : "#94A3B8", fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis hide />
        <Tooltip formatter={(v: any) => `₹${Number(v || 0).toLocaleString("en-IN")}`} contentStyle={{ background: isLight ? "#FFFFFF" : "#0B1119", border: isLight ? "1px solid #CBD5E1" : "1px solid rgba(201,160,99,0.3)", borderRadius: 8, fontSize: 12, color: isLight ? "#0F172A" : "#F4EFEA" }} labelStyle={{ color: isLight ? "#0F172A" : "#F4EFEA" }} />
        <Bar dataKey="value" name="Amount" fill={isLight ? "#16A34A" : "#4ADE80"} radius={[4, 4, 0, 0]} barSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}
