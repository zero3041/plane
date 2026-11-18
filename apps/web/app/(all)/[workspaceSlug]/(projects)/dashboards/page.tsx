import { observer } from "mobx-react";
import { useParams, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { DashboardsOutline } from "@makeplane/propel/icons";
import { Breadcrumbs } from "@plane/blocks/breadcrumb";
import { Header } from "@plane/blocks/layout";
import { useTranslation } from "@plane/i18n";
import type { IPersonalDashboardParams, IPersonalDashboardResponse } from "@plane/types";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { PageHead } from "@/components/core/page-title";
import { useUser } from "@/hooks/store/user";
import { UserService } from "@/services/user.service";
import {
  getDashboardFilters,
  getDashboardViewFilters,
  getPersonalDashboardKey,
} from "@/components/personal-dashboard/helpers";
import { PersonalDashboardBuilder } from "@/components/personal-dashboard/dashboard-builder";

const userService = new UserService();
const PAGE_SIZE = 50;

function WorkspaceDashboardsPage() {
  const { workspaceSlug } = useParams();
  const { t } = useTranslation();
  const { data: user } = useUser();
  const searchParams = useSearchParams();
  const workspace = workspaceSlug?.toString() ?? "";
  const filters = getDashboardFilters(new URLSearchParams(searchParams.toString()));
  const scopedFilters = { ...filters, workspace_slug: workspace };
  const personalIssuesParams: IPersonalDashboardParams = {
    ...getDashboardViewFilters(scopedFilters),
    bucket: scopedFilters.bucket,
    sort_by: scopedFilters.sort_by,
    sort_direction: scopedFilters.sort_direction,
    per_page: PAGE_SIZE,
  };
  const { data: fallbackData } = useSWR<IPersonalDashboardResponse>(
    getPersonalDashboardKey(user?.id, scopedFilters, null),
    () => userService.getPersonalIssues(personalIssuesParams),
    { revalidateOnFocus: true, keepPreviousData: true }
  );
  const title = t("workspace_dashboards");

  return (
    <>
      <PageHead title={title} />
      <Header>
        <Header.LeftItem>
          <Breadcrumbs>
            <Breadcrumbs.Item
              component={
                <BreadcrumbLink label={title} icon={<DashboardsOutline className="h-4 w-4 text-tertiary" />} />
              }
            />
          </Breadcrumbs>
        </Header.LeftItem>
      </Header>
      <ContentWrapper className="bg-surface-1 px-5 py-6 md:px-8">
        <PersonalDashboardBuilder userId={user?.id} filters={scopedFilters} fallbackData={fallbackData} />
      </ContentWrapper>
    </>
  );
}

export default observer(WorkspaceDashboardsPage);
