/**
 * Daily tips API を TanStack Query で扱う。
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  type Query,
} from "@tanstack/react-query";
import {
  DailyTipResponseSchema,
  DailyTipsResponseSchema,
  OkResponseSchema,
  TipPromptResponseSchema,
  TipPromptsResponseSchema,
  type CreateTipPromptRequest,
  type DailyTipStatus,
  type DailyTipsResponse,
  type TipPromptsResponse,
  type UpdateTipPromptRequest,
} from "@shared/schemas";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";

export const tipsQueryKeys = {
  all: ["tips"] as const,
  prompts: ["tips", "prompts"] as const,
  list: (status: DailyTipStatus) => ["tips", "list", status] as const,
};

async function invalidateTips(queryClient: ReturnType<typeof useQueryClient>) {
  await queryClient.invalidateQueries({ queryKey: tipsQueryKeys.all });
}

type TipsRefetchInterval<T> =
  | number
  | false
  | ((
      query: Query<T, Error, T, readonly unknown[]>,
    ) => number | false | undefined);

export function useTipPromptsQuery(options?: {
  refetchInterval?: TipsRefetchInterval<TipPromptsResponse>;
}) {
  return useQuery({
    queryKey: tipsQueryKeys.prompts,
    queryFn: () => apiGet("/api/tip-prompts", TipPromptsResponseSchema),
    refetchInterval: options?.refetchInterval,
  });
}

export function useDailyTipsQuery(
  status: DailyTipStatus,
  options?: { refetchInterval?: TipsRefetchInterval<DailyTipsResponse> },
) {
  return useQuery({
    queryKey: tipsQueryKeys.list(status),
    queryFn: () =>
      apiGet(`/api/tips?status=${status}`, DailyTipsResponseSchema),
    refetchInterval: options?.refetchInterval,
  });
}

export function useCreateTipPromptMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTipPromptRequest) =>
      apiPost("/api/tip-prompts", TipPromptResponseSchema, input),
    onSuccess: async () => {
      await invalidateTips(queryClient);
    },
  });
}

export function useUpdateTipPromptMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      promptId,
      input,
    }: {
      promptId: string;
      input: UpdateTipPromptRequest;
    }) =>
      apiPatch(`/api/tip-prompts/${promptId}`, TipPromptResponseSchema, input),
    onSuccess: async () => {
      await invalidateTips(queryClient);
    },
  });
}

export function useDeleteTipPromptMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (promptId: string) =>
      apiDelete(`/api/tip-prompts/${promptId}`, OkResponseSchema),
    onSuccess: async () => {
      await invalidateTips(queryClient);
    },
  });
}

export function useRetryTipPromptMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (promptId: string) =>
      apiPost(`/api/tip-prompts/${promptId}/retry`, OkResponseSchema),
    onSuccess: async () => {
      await invalidateTips(queryClient);
    },
  });
}

export function useMarkTipReadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tipId: string) =>
      apiPost(`/api/tips/${tipId}/read`, DailyTipResponseSchema),
    onSuccess: async () => {
      await invalidateTips(queryClient);
    },
  });
}

export function useSaveTipMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tipId: string) =>
      apiPost(`/api/tips/${tipId}/save`, DailyTipResponseSchema),
    onSuccess: async () => {
      await invalidateTips(queryClient);
    },
  });
}

export function useUnsaveTipMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tipId: string) =>
      apiPost(`/api/tips/${tipId}/unsave`, DailyTipResponseSchema),
    onSuccess: async () => {
      await invalidateTips(queryClient);
    },
  });
}
