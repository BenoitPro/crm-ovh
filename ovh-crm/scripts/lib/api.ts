export const graphqlRequest = async <T>(
  apiUrl: string,
  apiKey: string,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> => {
  const response = await fetch(`${apiUrl}/graphql`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  const responseBody = (await response.json()) as { data?: T; errors?: unknown[] };

  if (responseBody.errors) {
    throw new Error(`GraphQL error: ${JSON.stringify(responseBody.errors)}`);
  }

  if (!responseBody.data) {
    throw new Error('GraphQL response contained no data.');
  }

  return responseBody.data;
};

export const restRequest = async <T>(
  apiUrl: string,
  apiKey: string,
  endpoint: string,
  options: RequestInit = {},
): Promise<T> => {
  const url = `${apiUrl}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  const responseBody = (await response.json()) as Record<string, unknown>;

  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} on ${endpoint}: ${JSON.stringify(responseBody)}`,
    );
  }

  return responseBody as T;
};
