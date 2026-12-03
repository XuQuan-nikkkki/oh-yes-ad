import { requireAuthenticatedEmployee } from "@/lib/api-permissions";
import { calculateProjectPersonnelCost } from "@/lib/project-personnel-cost";
import { prisma } from "@/lib/prisma";
import { getNumericSystemSettings } from "@/lib/system-settings.server";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { response } = await requireAuthenticatedEmployee();
  if (response) return response;
  const { id } = await context.params;
  const [project, adjustments, settings] = await Promise.all([
    prisma.project.findUnique({
      where: { id },
      select: {
        actualWorkEntries: {
          select: {
            startDate: true,
            endDate: true,
            employee: {
              select: {
                id: true,
                salary: true,
                socialSecurity: true,
                providentFund: true,
                workstationCost: true,
                utilityCost: true,
                compensationHistories: {
                  select: {
                    effectiveDate: true,
                    salary: true,
                    socialSecurity: true,
                    providentFund: true,
                    workstationCost: true,
                    utilityCost: true,
                  },
                  orderBy: [{ effectiveDate: "asc" }, { changedAt: "asc" }],
                },
              },
            },
          },
        },
      },
    }),
    prisma.workdayAdjustment.findMany({
      select: {
        startDate: true,
        endDate: true,
        changeTypeOption: { select: { value: true } },
      },
    }),
    getNumericSystemSettings(),
  ]);
  if (!project) return new Response("Not Found", { status: 404 });

  const totals = calculateProjectPersonnelCost(
    project.actualWorkEntries,
    adjustments.map((item) => ({
      startDate: item.startDate.toISOString(),
      endDate: item.endDate.toISOString(),
      changeType: item.changeTypeOption?.value ?? null,
    })),
    settings.employeeMonthlyWorkdayBase,
  );
  return Response.json(totals, { headers: { "Cache-Control": "no-store" } });
}
