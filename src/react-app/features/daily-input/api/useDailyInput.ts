/**
 * デイリーインプット API を TanStack Query で扱う。
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  type Query,
} from "@tanstack/react-query";
import {
  DailyInputResponseSchema,
  DailyInputsResponseSchema,
  DailyInputTopicResponseSchema,
  DailyInputTopicsResponseSchema,
  OkResponseSchema,
  type CreateDailyInputTopicRequest,
  type DailyInputStatus,
  type DailyInputTopicResponse,
  type DailyInputsResponse,
  type DailyInputTopicsResponse,
  type UpdateDailyInputTopicRequest,
} from "@shared/schemas";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";

export const dailyInputQueryKeys = {
  all: ["daily-input"] as const,
  topics: (includeDisabledWithSaved?: boolean) =>
    ["daily-input", "topics", includeDisabledWithSaved ?? false] as const,
  topic: (topicId: string) => ["daily-input", "topic", topicId] as const,
  topicInputs: (topicId: string) =>
    ["daily-input", "topic-inputs", topicId] as const,
  list: (status: DailyInputStatus, topicId?: string) =>
    ["daily-input", "list", status, topicId ?? ""] as const,
};

async function invalidateDailyInput(
  queryClient: ReturnType<typeof useQueryClient>,
) {
  await queryClient.invalidateQueries({ queryKey: dailyInputQueryKeys.all });
}

type RefetchInterval<T> =
  | number
  | false
  | ((
      query: Query<T, Error, T, readonly unknown[]>,
    ) => number | false | undefined);

export function useDailyInputTopicsQuery(options?: {
  includeDisabledWithSaved?: boolean;
  refetchInterval?: RefetchInterval<DailyInputTopicsResponse>;
}) {
  const includeDisabledWithSaved = options?.includeDisabledWithSaved ?? false;
  const query = includeDisabledWithSaved ? "?includeDisabledWithSaved=1" : "";
  return useQuery({
    queryKey: dailyInputQueryKeys.topics(includeDisabledWithSaved),
    queryFn: () =>
      apiGet(`/api/daily-input/topics${query}`, DailyInputTopicsResponseSchema),
    refetchInterval: options?.refetchInterval,
  });
}

export function useDailyInputTopicQuery(
  topicId: string,
  options?: {
    refetchInterval?: RefetchInterval<DailyInputTopicResponse>;
  },
) {
  return useQuery({
    queryKey: dailyInputQueryKeys.topic(topicId),
    queryFn: () =>
      apiGet(
        `/api/daily-input/topics/${topicId}`,
        DailyInputTopicResponseSchema,
      ),
    enabled: topicId.length > 0,
    refetchInterval: options?.refetchInterval,
  });
}

export function useDailyInputTopicInputsQuery(
  topicId: string,
  options?: { refetchInterval?: RefetchInterval<DailyInputsResponse> },
) {
  return useQuery({
    queryKey: dailyInputQueryKeys.topicInputs(topicId),
    queryFn: () =>
      apiGet(
        `/api/daily-input/topics/${topicId}/inputs`,
        DailyInputsResponseSchema,
      ),
    enabled: topicId.length > 0,
    refetchInterval: options?.refetchInterval,
  });
}

export function useDailyInputsQuery(
  status: DailyInputStatus,
  options?: {
    topicId?: string;
    refetchInterval?: RefetchInterval<DailyInputsResponse>;
  },
) {
  const topicId = options?.topicId;
  const topicQuery = topicId ? `&topicId=${encodeURIComponent(topicId)}` : "";
  return useQuery({
    queryKey: dailyInputQueryKeys.list(status, topicId),
    queryFn: () =>
      apiGet(
        `/api/daily-inputs?status=${status}${topicQuery}`,
        DailyInputsResponseSchema,
      ),
    refetchInterval: options?.refetchInterval,
  });
}

export function useCreateDailyInputTopicMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDailyInputTopicRequest) =>
      apiPost("/api/daily-input/topics", DailyInputTopicResponseSchema, input),
    onSuccess: async () => {
      await invalidateDailyInput(queryClient);
    },
  });
}

export function useUpdateDailyInputTopicMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      topicId,
      input,
    }: {
      topicId: string;
      input: UpdateDailyInputTopicRequest;
    }) =>
      apiPatch(
        `/api/daily-input/topics/${topicId}`,
        DailyInputTopicResponseSchema,
        input,
      ),
    onSuccess: async () => {
      await invalidateDailyInput(queryClient);
    },
  });
}

export function useDeleteDailyInputTopicMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (topicId: string) =>
      apiDelete(`/api/daily-input/topics/${topicId}`, OkResponseSchema),
    onSuccess: async () => {
      await invalidateDailyInput(queryClient);
    },
  });
}

export function useRetryDailyInputTopicMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (topicId: string) =>
      apiPost(`/api/daily-input/topics/${topicId}/retry`, OkResponseSchema),
    onSuccess: async () => {
      await invalidateDailyInput(queryClient);
    },
  });
}

export function useMarkDailyInputReadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inputId: string) =>
      apiPost(`/api/daily-inputs/${inputId}/read`, DailyInputResponseSchema),
    onSuccess: async () => {
      await invalidateDailyInput(queryClient);
    },
  });
}

export function useSaveDailyInputMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inputId: string) =>
      apiPost(`/api/daily-inputs/${inputId}/save`, DailyInputResponseSchema),
    onSuccess: async () => {
      await invalidateDailyInput(queryClient);
    },
  });
}

export function useUnsaveDailyInputMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inputId: string) =>
      apiPost(`/api/daily-inputs/${inputId}/unsave`, DailyInputResponseSchema),
    onSuccess: async () => {
      await invalidateDailyInput(queryClient);
    },
  });
}
