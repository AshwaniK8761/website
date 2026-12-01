// 4-week trend sparkline (expert wallet card). Own chunk so recharts is not in the main bundle.
import { BarChart, Bar, ResponsiveContainer } from "recharts";

export default function TrendBars({ data }: { data: Array<{ amount: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <Bar dataKey="amount" fill="#F59E0B" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
